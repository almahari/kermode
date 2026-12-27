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
      await p.goto((process.env.KERMODE_URL || "http://127.0.0.1:4317") + "/editor");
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
      const symbols =
        'kermode\nlayout right\ndocument A "Form"\nhexagon B\nsubroutine C\nA-.->B "==>"==>C<->D // keep';
      await p.fill("#source", symbols);
      await ready();
      await p.keyboard.press("Alt+Shift+f");
      await ready();
      assert.equal(
        await p.inputValue("#source"),
        symbols.replace('A-.->B "==>"==>C<->D', 'A -.-> B "==>" ==> C <-> D'),
      );
      assert.equal(await p.locator("#hitMap path").count(), 3);
      // Only .NET exposes the additional per-link options.

      const catalog = await p.request.get(
        new URL("/examples/kermode", p.url()).href,
      );
      if (Object.hasOwn(await catalog.json(), "Mixed arrows")) {
        await p.click("#style");
        await p.click("#arrowTab");
        await p.selectOption("#arrowSelect", "0");
        assert.equal(await p.inputValue("#arrowPattern"), "dotted");
        await p.selectOption("#arrowSelect", "1");
        assert.equal(await p.inputValue("#arrowWidth"), "4");
        await p.selectOption("#arrowSelect", "2");
        assert.match(await p.textContent("#arrowSelect option:checked"), /↔/);
        await p.click("#code");
        const chain =
          'kermode\ncurve rounded\nA->B "🗝 // login" color #225588=>C // keep\nA -> C\nwalkthrough "Demo" {\nstep 1 { flow B -> C }\n}';
        await p.fill("#source", chain);
        await ready();
        await p.click("#style");
        await p.click("#arrowTab");
        await p.selectOption("#arrowSelect", "1");
        assert.equal(await p.inputValue("#arrowPattern"), "dashed");
        assert.equal(await p.inputValue("#arrowRadius"), "12");
        await p.click("#routes [value=smooth]");
        await p.fill("#arrowWidth", "3");
        await p.selectOption("#arrowHead", "open");
        await p.click("#applyArrow");
        await ready();
        const styled = chain.replace(
          "=>C",
          "=>C curve smooth width 3 head open",
        );
        assert.equal(await p.inputValue("#source"), styled);
        await p.click("#resetArrow");
        await ready();
        assert.equal(await p.inputValue("#source"), chain);
        await p.click("#undo");
        await ready();
        assert.equal(await p.inputValue("#source"), styled);
        await p.click("#code");
      }
      const mermaid =
        'flowchart LR\nA --> B\nA --> C\n    linkStyle 0 stroke:#558822\n%% walkthrough "Demo" {\n%% step 1 { flow A -> C }\n%% }';
      await p.fill("#source", mermaid);
      await ready();
      await p.click("#style");
      await p.click("#arrowTab");
      await p.selectOption("#arrowSelect", "1");
      await p.click("#routes [value=rounded]");
      await p.fill("#arrowColor", "#be3366");
      await p.click("#applyArrow");
      await ready();
      assert.equal(
        await p.inputValue("#source"),
        mermaid.replace(
          "%% walkthrough",
          "    linkStyle 1 interpolate rounded stroke:#be3366\n%% walkthrough",
        ),
      );
      await p.fill("#arrowWidth", "4");
      await p.click("#applyArrow");
      await ready();
      assert.match(
        await p.inputValue("#source"),
        /stroke:#be3366,stroke-width:4px/,
      );
      await p.click("#resetArrow");
      await ready();
      assert.equal(await p.inputValue("#source"), mermaid);
      await p.click("#code");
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
