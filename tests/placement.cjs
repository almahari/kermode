const { chromium, webkit, firefox } = require("playwright");
const assert = require("node:assert/strict");
const url = process.env.KERMODE_URL || "http://127.0.0.1:4317";
(async () => {
  for (const engine of process.env.QUICK
    ? [chromium]
    : [chromium, webkit, firefox]) {
    const browser = await engine.launch();
    const p = await browser.newPage({ viewport: { width: 1280, height: 825 } });
    p.setDefaultTimeout(4500);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    const ready = () =>
      p.waitForFunction(
        () => document.querySelector("#live").textContent === "Live",
      );
    const source = () => p.inputValue("#source");
    const set = async (s) => {
      await p.fill("#source", s);
      await ready();
    };
    const button = async (id) => {
      await p.click("#" + id);
      await ready();
    };
    const node = p.locator('#hitMap rect[data-node="B"]');
    const center = async (el) => {
      const r = await el.boundingBox();
      return [r.x + r.width / 2, r.y + r.height / 2];
    };
    async function move(dx, dy, el = node) {
      const [x, y] = await center(el);
      await p.mouse.move(x, y);
      await p.mouse.down();
      await p.mouse.move(x + dx, y + dy, { steps: 5 });
    }
    const release = async () => {
      await p.mouse.up();
      await ready();
    };
    try {
      await p.goto(url + "/editor");
      await ready();
      for (const base of [
        "kermode\nlayout right\nA -> B -> C\nstyle B fill #123456",
        "flowchart LR\nA[UI] --> B{Check} --> C([Finish])",
      ]) {
        const native = base.startsWith("kermode");
        await set(base);
        await button("fit");
        await button("minus");
        const blank = await p.locator("#canvas").boundingBox();
        const [initialX] = await center(node);
        await p.mouse.move(blank.x + 24, blank.y + 24);
        await p.mouse.down();
        await p.mouse.move(blank.x + 40, blank.y + 24);
        await release();
        assert(Math.abs((await center(node))[0] - initialX - 16) < 2);
        assert.equal(await source(), base);
        await node.click();
        assert.equal(
          await p
            .locator("#source")
            .evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)),
          "B",
        );
        const before = await center(node);
        const oldPath = await p
          .locator("#hitMap path")
          .first()
          .getAttribute("d");
        await p.keyboard.down("Alt");
        await move(35, 79);
        await p.waitForFunction(
          (old) =>
            [...document.querySelectorAll(".dragCopy path[marker-end]")]
              .slice(0, 1)
              .some((el) => el.getAttribute("d") !== old),
          oldPath,
        );
        assert.equal(await source(), base);
        await release();
        await p.keyboard.up("Alt");
        const after = await center(node);
        assert(
          Math.abs(after[0] - before[0] - 35) < 2 &&
            Math.abs(after[1] - before[1] - 79) < 2,
          JSON.stringify({ before, after }),
        );
        const moved = await source();
        assert(
          moved.startsWith(
            base + "\n" + (native ? "place" : "    %% @place") + " B ",
          ),
        );
        assert.notEqual(
          await p.locator("#hitMap path").first().getAttribute("d"),
          oldPath,
        );
        await button("undo");
        assert.equal(await source(), base);
        await button("redo");
        assert.equal(await source(), moved);
        await move(-25, 30);
        await p.keyboard.press("Escape");
        await release();
        assert.equal(await source(), moved);
        assert.equal(await p.locator(".dragCopy").count(), 0);
        await move(-25, 30);
        await release();
        assert.equal((await source()).match(/place B/g).length, 1);
        await button("unpin");
        assert.equal(await source(), base);
        await node.dblclick();
        await p.fill("#nodeLabel", "New label");
        await p.click("#labelForm .primary");
        await p.waitForSelector("#labelDialog", { state: "hidden" });
        await ready();
        assert(
          (await source()).includes(
            native ? 'box B "New label"' : 'B{"New label"} --> C([Finish])',
          ),
        );
      }
      const pinned = "kermode\nA -> B\nplace A 0 0\nplace B 240 0 // keep";
      await set(pinned);
      await button("snapGrid");
      await p.keyboard.down("Shift");
      await move(46, 12);
      assert(await p.locator(".dragGuide.horizontal").isVisible());
      await release();
      await p.keyboard.up("Shift");
      assert.match(await source(), /place B (260|280|300) 0 \/\/ keep$/);
      await button("unpin");
      assert((await source()).endsWith("place A 0 0\n// keep"));
      const tour = '\nwalkthrough "Run" {\n  step 1 { flow A -> B }\n}';
      await set("kermode\nlayout right\nA -> B" + tour);
      await move(32, 54, p.locator('#player .stage g[data-id="B"]'));
      await release();
      assert(
        (await source()).includes("\nplace B ") &&
          (await source()).endsWith(tour),
      );
      assert(await p.locator("#player").isVisible());
      await set("flowchart TD\nsubgraph Demo\nA --> B\nend");
      assert(await p.locator("#snapGrid").isHidden());
      assert.deepEqual(errors, []);
      console.log(engine.name(), "preview placement passed");
    } catch (e) {
      console.error(engine.name(), { source: await source(), errors });
      throw e;
    } finally {
      await browser.close();
    }
  }
})();
