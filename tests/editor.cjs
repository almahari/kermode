const { chromium, webkit, firefox } = require("playwright"),
  assert = require("node:assert");
(async () => {
  for (const engine of [chromium, webkit, firefox]) {
    const b = await engine.launch();
    try {
      const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
      p.setDefaultTimeout(5000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.message));
      await p.goto(process.env.KERMODE_URL || "http://127.0.0.1:4317");
      const ready = async () => {
        await p.waitForFunction(
          () =>
            document.querySelector("#status").textContent === "Valid syntax",
        );
        await p.waitForFunction(
          () => document.querySelector("#drawing").naturalWidth > 0,
        );
      };
      await ready();
      await p.click("#style");
      await p.fill("#x", "166");
      await p.locator("#fill").fill("#abcdef");
      await p.click("#apply");
      await ready();
      assert.match(await p.inputValue("#source"), /@place A 166/);
      await p.click("#code");
      await p.click("#theme");
      await p.click("#themes [data-key=forest]");
      await ready();
      await p.click("#undo");
      await ready();
      for (const f of ["svg", "png", "jpg", "mmd"]) {
        await p.click("#export");
        const pending = p.waitForEvent("download");
        await p.click("[data-ext=" + f + "]");
        const file = await pending;
        assert(file.suggestedFilename().endsWith("." + f));
        assert(!(await file.failure()));
      }
      await p.click("#templates");
      await p.fill("#search", "sequence");
      await p.click("#list button");
      await ready();
      const s = await p.inputValue("#source");
      assert(s.startsWith("sequence"));
      await p.fill("#source", "bad syntax");
      await p.waitForSelector("#error");
      await p.fill("#source", s);
      await ready();
      await p.reload();
      await ready();
      assert.equal(await p.inputValue("#source"), s);
      await p.click("#plus");
      await p.click("#expand");
      await p.click("#fit");
      await p.click("#expand");
      await p.click("#syntax");
      await p.click("#nativeTemplates");
      await p.fill("#search", "Grid");
      await p.click("#list button");
      await ready();
      assert.equal(await p.textContent("#syntax"), "Kermode");
      await p.click("#style");
      await p.fill("#x", "180");
      await p.fill("#fill", "#e2abf7");
      await p.click("#apply");
      await ready();
      const native = await p.inputValue("#source");
      assert.match(native, /place ui 180 /);
      assert.match(native, /style ui fill #e2abf7/);
      assert(!native.includes("%%"));
      await p.click("#export");
      const pending = p.waitForEvent("download");
      await p.click("[data-ext=kmd]");
      const download = await pending;
      assert(download.suggestedFilename().endsWith(".kmd"));
      assert.equal(
        require("node:fs").readFileSync(await download.path(), "utf-8"),
        native,
      );
      await p.click("#code");
      await p.fill("#source", "kermode\nA ->");
      await p.waitForSelector("#error");
      assert.match(await p.textContent("#error"), /Line 2/);
      await p.setInputFiles("#file", {
        name: "diagram.kmd",
        mimeType: "text/plain",
        buffer: Buffer.from(native),
      });
      await ready();
      assert.equal(await p.inputValue("#source"), native);
      await p.reload();
      await ready();
      assert.equal(await p.inputValue("#source"), native);
      await p.fill("#source", s);
      await ready();
      assert.equal(await p.textContent("#syntax"), "Mermaid");
      assert.equal(await p.getAttribute("#sourceExport", "data-ext"), "mmd");
      await p.setViewportSize({ width: 390, height: 844 });
      await p.click("#templates");
      await p.click("#list button");
      await ready();
      assert.deepEqual(errors, []);
      console.log(engine.name(), "ok");
    } finally {
      await b.close();
    }
  }
})();
