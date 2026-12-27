const { chromium, webkit, firefox } = require("playwright"),
  assert = require("node:assert/strict");
const url = process.env.KERMODE_URL || "http://127.0.0.1:4317";
(async () => {
  for (const engine of process.env.QUICK
    ? [chromium]
    : [chromium, webkit, firefox]) {
    const b = await engine.launch();
    try {
      const p = await b.newPage({ viewport: { width: 1280, height: 840 } });
      const errors = [];
      p.on("pageerror", (err) => {
        console.error(err);
        errors.push(err.message);
      });
      p.setDefaultTimeout(6000);
      await p.goto(url + "/editor");
      const example = (
        await (await p.request.get(url + "/examples/kermode")).json()
      )["Order replay"];
      await p.waitForSelector("#drawing");
      await p.fill("#source", example);
      await p.waitForSelector(".scene-info details");
      assert.match(await p.textContent(".scene-info"), /order-42/);
      assert.match(await p.textContent(".executing"), /const body/);
      await p.click(".walk-all");
      const blocks = p.locator(".walk-overview li:first-child code");
      assert.equal(await blocks.count(), 1);
      assert.match(await blocks.innerText(), /const body/);
      assert.deepEqual(
        await p.locator(".walk-overview .choice").allTextContents(),
        ["Save → Saved", "Timeout → Database unavailable"],
      );
      await p.click(".walk-close");
      await p.fill("#player input", "2300");
      assert.match(await p.textContent(".executing"), /await post/);
      await p.click(".play");
      await p.waitForFunction(() =>
        document
          .querySelector(".walk-count")
          .textContent.includes("Press play"),
      );
      assert.match(await p.textContent(".queue"), /#42/);
      await p.fill("#player input", "5900");
      await p.click("button:text('Timeout →')");
      assert.match(await p.textContent(".failed"), /timeout/);
      await p.click("button:text('Retry →')");
      assert.match(await p.textContent(".scene-info"), /attempt = 2/);
      await p.click("button:text('Recovered →')");
      assert.match(await p.textContent(".scene-info table"), /pending/);
      await p.click('[title="Next step"]');
      assert.match(await p.textContent(".scene-info table"), /paid/);
      await p.click('[title="Previous step"]');
      assert.match(await p.textContent(".scene-info table"), /pending/);
      await p.selectOption("[aria-label=Scenario]", "0");
      await p.click("#walk");
      await p.click('.step-row:first-child button:text("Edit")');
      const audio = Buffer.alloc(1644);
      audio.write("RIFF");
      audio.writeUInt32LE(audio.length - 8, 4);
      audio.write("WAVEfmt ", 8);
      audio.writeUInt32LE(16, 16);
      audio.writeUInt16LE(1, 20);
      audio.writeUInt16LE(1, 22);
      audio.writeUInt32LE(8000, 24);
      audio.writeUInt32LE(16000, 28);
      audio.writeUInt16LE(2, 32);
      audio.writeUInt16LE(16, 34);
      audio.write("data", 36);
      audio.writeUInt32LE(1600, 40);
      await p.setInputFiles("#recording", {
        name: "clip.wav",
        mimeType: "audio/wav",
        buffer: audio,
      });
      await p.waitForSelector("#stepSnippets audio");
      await p.click("#saveStep");
      await p.waitForSelector("#editStep", { state: "hidden" });
      await p.waitForSelector('.scene-info span:text("Narration")');
      const source = await p.inputValue("#source");
      assert(source.includes("data:audio/wav;base64,"));
      const exported = await p.request.post(url + "/render", {
        data: { source, format: "html" },
      });
      assert(exported.ok());
      const offline = await b.newPage();
      offline.setDefaultTimeout(5000);
      offline.on("pageerror", (err) => errors.push(err.message));
      await offline.context().setOffline(true);
      await offline.setContent(await exported.text());
      await offline.click(".walk-audio");
      await offline.click(".play");
      await offline.waitForFunction(
        () => +document.querySelector("input").value > 150,
      );
      await offline.click(".play");
      await offline.fill("input", "6500");
      await offline.click(".walk-all");
      await offline.click(".walk-overview .choice:text('Save → Saved')");
      assert(!(await offline.isVisible(".walk-overview")));
      assert.match(await offline.textContent(".scene-info table"), /pending/);
      await offline.close();
      const bad = await p.request.post(url + "/render", {
        data: { source: example.replace('"Save":"Saved"', '"Save":"Missing"') },
      });
      assert(!bad.ok());
      assert.match(await bad.text(), /choices/);
      const mermaid =
        "flowchart LR\nclient --> api\napi --> queue\nqueue --> db\n" +
        example
          .slice(example.indexOf("walkthrough"))
          .split("\n")
          .map((l) => "%% " + l)
          .join("\n");
      const result = await p.request.post(url + "/render", {
        data: { source: mermaid },
      });
      assert(result.ok(), (await result.text()).slice(0, 100));
      assert.equal((await result.json()).tours.length, 5);
      assert.deepEqual(errors, []);
      console.log(
        engine.name(),
        "scene playback, choices, audio attachment and offline HTML passed",
      );
    } finally {
      await b.close();
    }
  }
})();
