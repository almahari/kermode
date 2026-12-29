// Run with KERMODE_EXE set to the .NET or Rust binary. Use disposable projects only.
const { chromium, webkit, firefox } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createInterface } = require("node:readline");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

async function check(browser, url, root) {
  const page = await browser.newPage({
    viewport: { width: 1230, height: 800 },
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.setDefaultTimeout(6000);
  const file = (name) =>
    page.locator('#fileEntries [data-path="' + name + '"]');
  const wait = (selector) => page.waitForSelector(selector);
  const current = async (name) => {
    await page
      .locator('#previewTabs [aria-selected=true][title="' + name + '"]')
      .waitFor();
    await wait(".filePane:visible:not([aria-busy]) .previewBody");
  };
  const button = (name) => page.getByRole("button", { name, exact: true });
  const dialog = page.locator("dialog[open]");
  const click = (selector) => page.click(selector);
  const search = async (term) => {
    await page.keyboard.press("Control+Shift+f");
    await dialog.locator("input").fill(term);
    await dialog.locator("mark").first().waitFor();
    await dialog.locator("button").filter({ hasText: term }).first().click();
  };
  try {
    await page.goto(url + "/files");
    await file("Guide.md").waitFor();
    await search("Unique passage");
    await current("Guide.md");
    await click("#toggleContents");
    await click("#contentsList > button:last-child");
    assert(
      await page
        .locator(".filePane:visible")
        .evaluate((el) => el.scrollTop > 0),
    );
    await click("#toggleContents");
    await click("#splitView");
    await dialog.getByText("Architecture.kmd", { exact: true }).click();
    await wait("#sidePane .fileCanvas svg");
    assert(await page.isVisible(".filePane:visible .markdown-body"));
    await click("#swapPreview");
    await current("Architecture.kmd");
    await wait("#sidePane .markdown-body");
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: process.env.SCREENSHOTS + "split.png" });
    await click("#closeSplit");
    await page.locator(".filePane:visible a[data-nested]").dblclick();
    await current("Services/Auth.kmd");
    await click("#parentDiagram");
    await current("Architecture.kmd");
    await search("TokenFactory");
    await current("Services/Auth.kmd");
    await search("Reject the attempt");
    await current("Replay.kmd");
    await page
      .locator(".filePane:visible .walk-copy strong")
      .filter({ hasText: "Reject the attempt" })
      .waitFor();
    await click("#knowledgeGraph");
    await dialog.locator(".graphNode").first().waitFor();
    if (process.env.SCREENSHOTS)
      await page.screenshot({ path: process.env.SCREENSHOTS + "graph.png" });
    assert.equal(await dialog.locator(".graphSurface > svg > path").count(), 3);
    await dialog.locator("input").fill("Architecture");
    assert.equal(await dialog.locator(".graphNode").count(), 3);
    await dialog.locator('[title="Guide.md"]').click();
    await current("Guide.md");

    await file("Guide.md").click({ button: "right" });
    await button("Duplicate").click();
    await button("Duplicate").click();
    await current("Guide copy.md");
    await file("Guide copy.md").press("F2");
    await dialog.locator("input").fill("Notes.md");
    await button("Rename").click();
    await current("Notes.md");
    await file("Notes.md").dragTo(file("Services"));
    await button("Move").click();
    await current("Services/Notes.md");
    await file("Services/Notes.md").hover();
    await file("Services/Notes.md").locator(".fileMore").click();
    await button("Move").click();
    await dialog.locator("select").selectOption("");
    await button("Move").click();
    await current("Notes.md");
    await file("Notes.md").press("Delete");
    await button("Delete").click();
    await dialog.waitFor({ state: "hidden" });
    assert(!fs.existsSync(path.join(root, "Notes.md")));
    assert(fs.existsSync(path.join(root, "Guide.md")));

    await click("#changeProject");
    await dialog.getByText("Services", { exact: true }).click();
    await file("Auth.kmd").waitFor();
    assert.equal(await file("Guide.md").count(), 0);
    await click("#changeProject");
    await dialog.getByText("Secondary", { exact: true }).click();
    await file("Guide.md").click();
    await current("Guide.md");
    await wait(".filePane:visible #second-project");
    await click("#editPreview");
    await wait("#source:visible");
    assert.equal(await page.inputValue("#source"), "# Second project");
    await click("#toggleContents");
    await click("#contentsList > button");
    await click("#files");
    await wait(".filePane:visible #second-project");
    await click("#changeProject");
    await dialog.getByText("Primary", { exact: true }).click();
    await file("Guide.md").click();
    await wait(".filePane:visible #guide");
    await page.setViewportSize({ width: 390, height: 750 });
    await click("#toggleContents");
    await click("#contentsList > button:last-child");
    assert(!(await page.isVisible("#contentsList")));
    await click("#splitView");
    await dialog.getByText("Architecture.kmd", { exact: true }).click();
    await wait("#sidePane .fileCanvas svg");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await click("#closeSplit");
    assert.deepEqual(errors, []);
  } catch (e) {
    console.error(page.url(), errors, await dialog.allTextContents());
    throw e;
  } finally {
    await page.close();
  }
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kermode-projects-"));
  const root = path.join(tmp, "Primary");
  const second = path.join(tmp, "Secondary");
  fs.mkdirSync(path.join(root, "Services"), { recursive: true });
  fs.mkdirSync(second);
  fs.writeFileSync(path.join(second, "Guide.md"), "# Second project");
  fs.writeFileSync(
    path.join(root, "Guide.md"),
    "# Guide\n\n[Architecture](Architecture.kmd) · [[Replay.kmd]]\n\nUnique passage\n\n" +
      "Read more about the authentication flow.\n\n".repeat(35) +
      "## Details",
  );
  fs.writeFileSync(
    path.join(root, "Architecture.kmd"),
    'kermode\nClient -> Auth\nclick Auth "Services/Auth.kmd"',
  );
  fs.writeFileSync(
    path.join(root, "Services/Auth.kmd"),
    "kermode\nAuth -> TokenFactory",
  );
  fs.writeFileSync(
    path.join(root, "Replay.kmd"),
    require("../ui/kermode.json")["Login walkthrough"],
  );
  const server = spawn(
    process.env.KERMODE_EXE || "./target/debug/kermode",
    ["serve", "--no-open", "--port", "0", "--diagrams-dir", root],
    {
      env: { ...process.env, KERMODE_WORKSPACES: second },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  try {
    const output = createInterface({ input: server.stdout });
    const [line] = await once(output, "line");
    const url = line.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const send = (action, path, fields = {}) =>
      fetch(url + "/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, path, ...fields }),
      });
    const file = "Guide.md";
    const { version } = await (await send("open", file)).json();
    for (const destination of [
      "../Other.md",
      "Services/../Other.md",
      "Replay.kmd",
      ".hidden.md",
      "Bad.txt",
    ])
      assert(!(await send("move", file, { version, destination })).ok);
    assert(!(await send("delete", file, { version: "stale" })).ok);
    assert(!(await send("list", "", { workspace: "main/../Secondary" })).ok);
    assert(!(await send("open", file, { workspace: "unknown" })).ok);
    console.log("Workspace boundaries, collisions and stale deletes passed");
    for (const engine of process.env.QUICK
      ? [chromium]
      : [chromium, webkit, firefox]) {
      const browser = await engine.launch();
      try {
        await check(browser, url, root);
        console.log(
          engine.name(),
          "project navigation and file operations passed",
        );
      } finally {
        await browser.close();
      }
    }
  } finally {
    server.kill();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
