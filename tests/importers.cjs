const { chromium } = require("playwright"),
  assert = require("node:assert/strict");
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage();
    p.setDefaultTimeout(6000);
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto((process.env.KERMODE_URL || "http://127.0.0.1:4317") + "/editor");
    await p.waitForSelector("#drawing");
    const old = await p.inputValue("#source");
    await p.click("#import");
    const names = await p.locator("#importType option").allTextContents();
    const expected = [
      "||--o{",
      "GET /orders",
      "quantity",
      "@id",
      "depends on",
      "selects",
      "uses",
      "Store",
      "<|..",
      "GET /orders",
      "walkthrough",
      "Merge",
      "Timeout",
    ];
    assert.equal(names.length, expected.length);
    async function generate() {
      await p.click("#generate");
      await p.waitForFunction(
        () =>
          !document.querySelector("#acceptImport").disabled ||
          document.querySelector("#importMessage").classList.contains("bad"),
      );
      return await p.inputValue("#generated");
    }
    for (let i = 0; i < names.length; i++) {
      await p.selectOption("#importType", String(i));
      await p.click("#sampleData");
      const code = await generate();
      if (await p.isDisabled("#acceptImport"))
        errors.push(names[i] + " " + (await p.textContent("#importMessage")));
      if (!code.includes(expected[i]))
        errors.push(names[i] + " missing " + expected[i]);
    }
    await p.selectOption("#importType", { label: "C# solution" });
    await p.setInputFiles(
      "#importFiles",
      ["App", "Data"].map((name, i) => ({
        name: name + ".csproj",
        mimeType: "application/xml",
        buffer: Buffer.from(
          i
            ? "<Project/>"
            : '<Project><ProjectReference Include="Data.csproj"/></Project>',
        ),
      })),
    );
    await p.waitForFunction(() =>
      document.querySelector("#importInput").value.includes("ProjectReference"),
    );
    assert.match(await generate(), /N1 -> N2/);
    await p.selectOption("#importType", { label: "HAR" });
    await p.fill(
      "#importInput",
      '{"log":{"entries":[{"request":{"url":"https://example.com/api?private=secret","method":"POST","headers":["secret"]}}]}}',
    );
    assert(!(await generate()).includes("secret"));
    await p.fill("#importInput", "{");
    await generate();
    assert(await p.isDisabled("#acceptImport"));
    await p.selectOption("#importType", { label: "OpenTelemetry" });
    await p.click("#sampleData");
    await generate();
    assert.equal(await p.inputValue("#source"), old);
    assert.deepEqual(errors, []);
    await p.click("#acceptImport");
    await p.waitForSelector("#player .play");
    assert.equal(await p.locator("#docTabs>div").count(), 2);
    console.log("All " + names.length + " formats passed");
  } finally {
    await b.close();
  }
})();
