const { chromium, webkit, firefox } = require("playwright");
const assert = require("node:assert/strict");
const url = process.env.KERMODE_URL || "http://127.0.0.1:4317";
(async () => {
  for (const engine of process.env.QUICK
    ? [chromium]
    : [chromium, webkit, firefox]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({
        viewport: { width: 1280, height: 840 },
      });
      const errors = [];
      page.setDefaultTimeout(6000);
      page.on("pageerror", (e) => errors.push(e.message));
      // Exercise Copy without changing the system clipboard.
      await page.addInitScript(() =>
        Object.defineProperty(navigator, "clipboard", {
          value: {
            writeText: async (text) => {
              window.copied = text;
            },
          },
        }),
      );
      await page.goto(url + "/help#reference");
      await page.waitForSelector("#reference tbody");
      const table = page.locator("#reference table");
      assert.equal(await table.count(), 1);
      await page.waitForFunction(
        () =>
          document.querySelectorAll("#reference svg g[data-id]").length >= 64,
      );
      const dotnet = await page
        .locator("#buildNote")
        .evaluate((el) => el.textContent.includes(".NET 8 edition"));
      assert.equal(
        await table.locator("code").filter({ hasText: "head open" }).count(),
        dotnet ? 1 : 0,
      );
      if (engine === chromium) {
        const entries = await page.evaluate(() =>
          referenceRows(examples, mermaid),
        );
        assert.equal(entries.length, await table.locator("code").count());
        for (const { name, source } of entries) {
          const res = await page.request.post(url + "/render", {
            data: { source, theme: "bloom" },
          });
          assert(res.ok(), name + " failed to render\n" + source);
          await res.dispose();
        }
        console.log(entries.length, "reference examples rendered");
      }
      await page.selectOption("#topic", "Shapes");
      await page.fill("#lookup", "Kermode diamond");
      assert.equal(await table.locator("code:visible").count(), 1);
      await page.click(
        '#reference button[aria-label="Copy Kermode Diamond example"]',
      );
      assert.equal(
        await page.evaluate(() => window.copied),
        'kermode\ndiamond A "Ready?"',
      );
      await page.click('a[href="#markdown"]');
      await page.fill("#mdSearch", "task lists");
      assert.equal(
        await page.locator("#mdExamples section:visible").count(),
        1,
      );
      await page.click(
        '#mdExamples button[aria-label="Copy Markdown Task lists example"]',
      );
      assert.match(await page.evaluate(() => window.copied), /- \[x\] Write/);
      await page.click("#mdClear");
      assert((await page.locator("#mdExamples section:visible").count()) >= 18);
      await page.click(".reference-link");
      await page.fill("#lookup", "impossible-search");
      assert(await page.isVisible("#noMatch"));
      await page.click("#clearLookup");
      assert(await table.isVisible());
      await page.click('a[href="#parallel"]');
      await page.waitForSelector("#live .play");
      const code = (await page.inputValue("article textarea")) + "\n";
      await page.fill("article textarea", code);
      await page.click(".reference-link");
      await page.selectOption("#topic", "Arrows");
      await page.fill("#lookup", "Mermaid <-->");
      assert.equal(
        await table.locator("code:visible").first().textContent(),
        "A <--> B",
      );
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw Error("denied");
        };
      });
      await page.click(
        '#reference button[aria-label="Copy Mermaid Two-way arrow example"]',
      );
      await page.waitForSelector("#manualCopy[open]");
      assert.equal(
        await page.inputValue("#copyText"),
        "flowchart LR\nA <--> B",
      );
      await page.keyboard.press("Escape");
      await page.setViewportSize({ width: 360, height: 780 });
      await page.click("#clearLookup");
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
      await page.click('a[href="#parallel"]');
      await page.waitForSelector("article textarea");
      assert.equal(await page.inputValue("article textarea"), code);
      assert.deepEqual(errors, []);
      console.log(engine.name(), "quick reference passed");
    } finally {
      await browser.close();
    }
  }
})();
