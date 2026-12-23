const { chromium, webkit, firefox } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
(async () => {
  for (const engine of [chromium, webkit, firefox]) {
    const b = await engine.launch();
    try {
      const page = await b.newPage({ viewport: { width: 1280, height: 850 } });
      const errors = [];
      page.on("pageerror", (err) => errors.push(err.message));
      page.setDefaultTimeout(7500);
      await page.goto(process.env.KERMODE_URL || "http://127.0.0.1:4317");
      await page.waitForSelector("#drawing");
      await page.click("#walk");
      await page.click("text=Try the login example");
      await page.click(".step-row:nth-child(4) .jump");
      await page.fill("#player input", "8200");
      assert.equal(await page.locator("#player .lanes span").count(), 2);
      assert.equal(await page.locator("#player circle").count(), 2);
      await page.selectOption("#editTour", "1");
      assert.match(await page.textContent(".walk-copy strong"), /Attempt/);
      await page.click("#newStep");
      await page.fill("#stepTitle", "Two checks");
      await page.fill("#stepText", "Run both requests.");
      await page.click("#insertAction");
      await page.selectOption("#action", "pulse");
      await page.click("#insertAction");
      await page.click("#parallel");
      await page.click("text=Save step");
      await page.waitForSelector("#steps .step-row:nth-child(4)");
      assert.match(await page.inputValue("#source"), /%% .*Two checks/);
      await page.click('.step-row:nth-child(4) [title="Move up"]');
      await page.waitForSelector(
        '.step-row:nth-child(3):has-text("Two checks")',
      );
      await page.click("#export");
      const download = page.waitForEvent("download");
      await page.click("[data-ext=html]");
      const file = await download;
      const offline = await b.newPage();
      await offline.context().setOffline(true);
      await offline.setContent(fs.readFileSync(await file.path(), "utf8"));
      await offline.click(".play", { timeout: 4000 });
      await offline.waitForFunction(
        () => +document.querySelector("input").value > 100,
      );
      await offline.click(".play");
      assert.equal(await offline.inputValue("[aria-label=Scenario]"), "1");
      await offline.context().setOffline(false);
      await offline.close();
      await page.click(".help-link");
      await page.waitForSelector("#still img[src]");
      await page.click('a[href="#parallel"]');
      await page.waitForSelector("#live .play");
      await page.click("#try");
      await page.waitForSelector("#player .play");
      assert.match(await page.inputValue("#source"), /parallel wait all/);
      await page.click("#walk");
      await page.click('.step-row:first-child button:text("Edit")');
      await page.fill("#stepText", "New explanation");
      await page.click("text=Save step");
      await page.waitForSelector('#player p:text("New explanation")');
      await page.click("#style");
      await page.fill("#x", "143");
      await page.click("#apply");
      await page.waitForSelector('#status:text("Valid syntax")');
      const source = await page.inputValue("#source");
      assert.match(source, /place UI 143/);
      assert(source.indexOf("place UI") < source.indexOf("walkthrough"));
      assert.deepEqual(errors, []);
      console.log(engine.name(), "walkthrough and help passed");
    } finally {
      await b.close();
    }
  }
})();
