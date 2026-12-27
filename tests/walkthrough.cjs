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
      await page.goto((process.env.KERMODE_URL || "http://127.0.0.1:4317") + "/editor");
      await page.waitForSelector("#drawing");
      assert(!(await page.isVisible("#toggleAnimation")));
      await page.click("#walk");
      await page.click("text=Try the login example");
      assert.match(await page.textContent(".snippets code"), /api\.post/);
      const toggle = page.locator("#toggleAnimation");
      const sourceBefore = await page.inputValue("#source");
      await page.click("#player .play");
      await page.waitForFunction(
        () => +document.querySelector("#player input").value > 100,
      );
      await toggle.click();
      assert(await page.isVisible("#drawing"));
      assert(!(await page.isVisible("#player")));
      assert.equal(await toggle.getAttribute("aria-label"), "Show animation");
      assert.equal(await page.getAttribute("#player .play", "title"), "Play");
      const paused = await page.inputValue("#player input");
      await page.click("#plus");
      await toggle.click();
      assert.equal(await page.inputValue("#player input"), paused);
      assert.equal(await page.inputValue("#source"), sourceBefore);
      assert(await page.isVisible("#player"));
      const allSteps = page.getByRole("button", { name: "All steps" });
      const overview = page.getByRole("dialog", { name: "Walkthrough steps" });
      const switcher = overview.getByRole("combobox", {
        name: "Walkthrough scenario",
      });
      const rows = overview.locator("li > button");
      await page.click("#player .play");
      await allSteps.click();
      assert.equal(await page.getAttribute("#player .play", "title"), "Play");
      assert.equal(await rows.count(), 5);
      assert.equal(await switcher.inputValue(), "0");
      assert.equal(await rows.first().getAttribute("aria-current"), "step");
      assert.match(await rows.nth(1).textContent(), /stored password hash/);
      const blocks = overview.locator("li").nth(1).locator("code");
      assert.equal(await blocks.count(), 2);
      assert.match(await blocks.first().innerText(), /SELECT id/);
      assert.match(await blocks.last().innerText(), /8 ms/);
      const branches = overview.locator("li").nth(3).locator(".walk-branch");
      assert.deepEqual(await branches.locator("b").allTextContents(), [
        "Session",
        "Audit",
      ]);
      assert.match(await branches.first().innerText(), /auth → token/);
      assert.match(await branches.first().innerText(), /token → auth/);
      assert.match(await branches.last().innerText(), /Record the sign-in/);
      assert.match(await branches.last().innerText(), /2\.5s/);
      const position = await page.inputValue("#player input");
      await overview.getByText("Hide code & logs").click();
      assert(!(await blocks.first().isVisible()));
      assert(await branches.first().isVisible());
      await overview.getByText("Show code & logs").click();
      assert(await blocks.last().isVisible());
      assert.equal(await page.inputValue("#player input"), position);
      await rows.nth(1).click();
      assert(!(await overview.isVisible()));
      assert.equal(await page.inputValue("#player input"), "2000");
      assert(await page.isVisible(".step-row:nth-child(2).current"));
      assert.match(await page.textContent(".snippets code"), /SELECT id/);
      await allSteps.click();
      assert.equal(await rows.nth(1).getAttribute("aria-current"), "step");
      await page.keyboard.press("Escape");
      await overview.waitFor({ state: "hidden" });
      assert.equal(await page.inputValue("#player input"), "2000");
      assert.equal(await page.inputValue("#source"), sourceBefore);
      await page.click('.snippets button:text("Logs")');
      assert.match(await page.textContent(".snippets code"), /8 ms/);
      await page.click(".step-row:nth-child(4) .jump");
      assert.match(await page.textContent(".snippets code"), /Promise\.all/);
      await page.click('.snippets button:text("Logs")');
      await page.fill("#player input", "8200");
      assert.match(await page.textContent(".snippets code"), /Session created/);
      assert.equal(await page.locator("#player .lanes span").count(), 2);
      assert.equal(await page.locator("#player circle").count(), 2);
      await page.selectOption("#editTour", "1");
      assert.match(await page.textContent(".walk-copy strong"), /Attempt/);
      await allSteps.click();
      assert.equal(await rows.count(), 3);
      assert.equal(await overview.locator(".walk-branch").count(), 0);
      assert.equal(await switcher.inputValue(), "1");
      await switcher.selectOption({ label: "Successful login" });
      assert(await overview.isVisible());
      assert.equal(
        await overview.locator("strong").innerText(),
        "Successful login",
      );
      assert.equal(await rows.count(), 5);
      assert.equal(await branches.count(), 2);
      assert.equal(await page.inputValue("#editTour"), "0");
      assert.equal(await page.inputValue(".walk-header select"), "0");
      assert.equal(await page.inputValue("#player input"), "0");
      assert.equal(await rows.first().getAttribute("aria-current"), "step");
      await switcher.selectOption({ label: "Invalid password" });
      assert.equal(
        await overview.locator("strong").innerText(),
        "Invalid password",
      );
      assert.equal(await rows.count(), 3);
      assert.equal(await page.inputValue(".walk-header select"), "1");
      assert.equal(await page.inputValue("#editTour"), "1");
      assert.match(
        await overview.locator("li").last().innerText(),
        /401 Unauthorized/,
      );
      await rows.last().click();
      assert.match(await page.textContent(".snippets code"), /status\(401\)/);
      await page.click('.snippets button:text("Logs")');
      assert.match(
        await page.textContent(".snippets code"),
        /401 Unauthorized/,
      );
      await toggle.click();
      await toggle.click();
      assert.equal(await page.inputValue("#editTour"), "1");
      assert.match(
        await page.textContent(".snippets code"),
        /401 Unauthorized/,
      );
      await page.click("#newStep");
      await page.fill("#stepTitle", "Two checks");
      await page.fill("#stepText", "Run both requests.");
      const code =
        "if (ok) {\n\tcheck(); // test\n}\n\n```\n</script><script>window.injected=true</script>";
      const logs = "%% INFO  ready\n  status=200\n";
      await page.click("#addCode");
      await page.fill('[aria-label="Code language"]', "js");
      await page.fill('textarea[aria-label="Code"]', code);
      await page.click("#addLogs");
      await page.fill('textarea[aria-label="Logs"]', logs);
      await page.click("#insertAction");
      await page.selectOption("#action", "pulse");
      await page.click("#insertAction");
      await page.click("#parallel");
      await page.click("text=Save step");
      await page.waitForSelector("#steps .step-row:nth-child(4)");
      assert.match(await page.inputValue("#source"), /%% .*Two checks/);
      assert.equal(await page.textContent(".snippets code"), code);
      assert.equal(await page.evaluate(() => window.injected), undefined);
      await page.click('.step-row:nth-child(4) button:text("Edit")');
      assert.equal(await page.inputValue('textarea[aria-label="Code"]'), code);
      assert.equal(await page.inputValue('textarea[aria-label="Logs"]'), logs);
      assert.doesNotMatch(await page.inputValue("#actions"), /check\(\)|INFO/);
      await page.click("#cancelStep");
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
      await offline.click(".walk-all");
      await offline.selectOption(".walk-overview select", "0");
      assert.equal(await offline.locator(".walk-overview li").count(), 5);
      await offline.selectOption(".walk-overview select", "1");
      assert.equal(await offline.locator(".walk-overview li").count(), 4);
      assert.deepEqual(
        await offline
          .locator(".walk-overview li:nth-child(3) code")
          .allTextContents(),
        [code, logs],
      );
      await offline.click(".walk-overview li:first-child > button");
      await offline.click('[title="Next step"]');
      await offline.click('[title="Next step"]');
      assert.equal(await offline.textContent(".snippets code"), code);
      await offline.click('.snippets button:text("Logs")');
      assert.equal(await offline.textContent(".snippets code"), logs);
      assert.equal(await offline.evaluate(() => window.injected), undefined);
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
      await page.click("#addLogs");
      await page.fill('textarea[aria-label="Logs"]', logs);
      await page.click("text=Save step");
      await page.waitForSelector('#player p:text("New explanation")');
      assert.equal(await page.textContent(".snippets code"), logs);
      await page.click('.step-row:first-child button:text("Edit")');
      await page.click("#stepSnippets button");
      await page.click("text=Save step");
      await page.waitForSelector(".snippets", { state: "hidden" });
      assert.doesNotMatch(await page.inputValue("#source"), /status=200/);
      await page.click("#style");
      await page.fill("#x", "143");
      await page.click("#apply");
      await page.waitForSelector('#status:text("Valid syntax")');
      const source = await page.inputValue("#source");
      assert.match(source, /place UI 143/);
      assert(source.indexOf("place UI") < source.indexOf("walkthrough"));
      await page.click("#code");
      const broken =
        'kermode\nA -> B\nwalkthrough "Demo" {\n  step 1 { pulse Missing }\n}';
      const base = page.waitForResponse(
        (r) =>
          r.url().endsWith("/render") &&
          r.request().postDataJSON().source === "kermode\nA -> B\n",
      );
      const previousImage = await page.getAttribute("#drawing", "src");
      await page.fill("#source", broken);
      await page.waitForSelector("#error:visible");
      await page.waitForSelector("#toggleAnimation:visible");
      await toggle.click();
      assert(await page.isVisible("#drawing"));
      assert(!(await page.isVisible("#error")));
      assert(await page.isVisible("#diagnostic"));
      assert.equal(await page.inputValue("#source"), broken);
      assert.match((await (await base).json()).svg, /data-id="A"/);
      await page.waitForFunction((old) => {
        const image = document.getElementById("drawing");
        return image.src !== old && image.complete && image.naturalWidth > 0;
      }, previousImage);
      const fixed = broken.replace("Missing", "A");
      await page.fill("#source", fixed);
      await page.waitForSelector('#status:text("Valid syntax")');
      assert(await page.isVisible("#canvas"));
      assert(!(await page.isVisible("#player")));
      await toggle.click();
      assert(await page.isVisible("#player"));
      await page.fill("#source", "kermode\nA -> B");
      await page.waitForSelector("#toggleAnimation", { state: "hidden" });
      assert(await page.isVisible("#drawing"));
      assert.deepEqual(errors, []);
      console.log(engine.name(), "walkthrough and help passed");
    } finally {
      await b.close();
    }
  }
})();
