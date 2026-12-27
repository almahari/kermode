const { chromium, webkit, firefox } = require("playwright");
const assert = require("node:assert/strict");
const url = process.env.KERMODE_URL || "http://127.0.0.1:4317";
(async () => {
  for (const engine of process.env.QUICK
    ? [chromium]
    : [chromium, webkit, firefox]) {
    const browser = await engine.launch();
    try {
      const p = await browser.newPage({
        viewport: { width: 1280, height: 825 },
      });
      p.setDefaultTimeout(5500);
      const errors = [];
      p.on("pageerror", (e) => {
        errors.push(e.message);
        console.error(e.message);
      });
      const ready = () =>
        p.waitForFunction(
          () => document.querySelector("#live").textContent === "Live",
        );
      await p.goto(url + "/editor");
      await ready();
      const initial = await p.inputValue("#source");
      await p.click("#newDoc");
      await ready();
      const source =
        'kermode\nbox A "A"\nA->B "A" // A\nplace A 0 50\nwalkthrough "A" {\nstep "A" {\n```js\nlet A = 1\n```\nflow A -> B\n}\n}';
      await p.fill("#source", source);
      await ready();
      await p.focus("#source");
      await p.keyboard.press("F2");
      await p.selectOption("#toolBody select", "A");
      await p.fill("#toolBody input", "NewId");
      await p.click("#toolBody .primary");
      await p.waitForSelector("#toolDialog", { state: "hidden" });
      await ready();
      const renamed = source
        .replace("box A", "box NewId")
        .replace("A->", "NewId->")
        .replace("place A", "place NewId")
        .replace("flow A", "flow NewId");
      assert.equal(await p.inputValue("#source"), renamed);
      await p.keyboard.press("Alt+Shift+f");
      await ready();
      assert((await p.inputValue("#source")).includes("    flow NewId -> B"));
      await p.click("#editTools");
      await p.click('button:text("Fold & navigate")');
      assert((await p.locator("#outline details").count()) >= 2);
      await p.click("#foldAll");
      assert.equal(await p.locator("#outline details[open]").count(), 0);
      await p.click("#exitFold");
      await p.click("#docTabs div:first-child button:first-child");
      await ready();
      assert.equal(await p.inputValue("#source"), initial);
      await p.reload();
      await ready();
      assert.equal(await p.locator("#docTabs>div").count(), 2);
      await p.click("#docTabs div:nth-child(2) button:first-child");
      await ready();
      await p.fill("#source", "kermode\nA -> B\nB -> C");
      await ready();
      await p.click("#findTool");
      await p.fill("#query", "B");
      assert.equal(await p.locator("#hitMap .match").count(), 1);
      await p.fill("#replacement", "Item");
      await p.click("#replaceAll");
      await ready();
      assert.equal(
        await p.inputValue("#source"),
        "kermode\nA -> Item\nItem -> C",
      );
      await p.click("#endFind");
      const point = await p
        .locator("#hitMap path")
        .last()
        .evaluate((el) => {
          const { x, y } = el
            .getPointAtLength(el.getTotalLength() / 2)
            .matrixTransform(el.getScreenCTM());
          return { x, y };
        });
      await p.mouse.click(point.x, point.y);
      assert.equal(
        await p
          .locator("#source")
          .evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)),
        "Item -> C",
      );
      await p.fill("#source", "kermode\nA ->");
      await p.waitForSelector("#diagnostic");
      assert.match(await p.textContent("#diagnostic"), /Line 2/);
      await p.fill("#source", "kermode\ndia");
      await p.keyboard.press("Control+Space");
      await p.waitForSelector("#completion");
      await p.keyboard.press("Tab");
      assert.equal(await p.inputValue("#source"), "kermode\ndiamond");
      await p.fill("#source", "flowchart LR\nA --> B --> C\nB[Label B]");
      await ready();
      await p.focus("#source");
      await p.keyboard.press("F2");
      await p.selectOption("#toolBody select", "B");
      await p.fill("#toolBody input", "Server");
      await p.click("#toolBody .primary");
      await p.waitForSelector("#toolDialog", { state: "hidden" });
      await ready();
      assert.equal(
        await p.inputValue("#source"),
        "flowchart LR\nA --> Server --> C\nServer[Label B]",
      );
      await p.fill("#source", initial);
      await ready();
      assert.deepEqual(errors, []);
      console.log(engine.name(), "studio passed");
    } finally {
      await browser.close();
    }
  }
})();
