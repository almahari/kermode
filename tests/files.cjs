// Run with KERMODE_EXE pointing at either build. Never touch the user's library.
const { chromium, firefox, webkit } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createInterface } = require("node:readline");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

async function checkWorkspace(browser, url, root) {
  const docs = path.join(root, "Handbook");
  const extra = path.join(docs, "Extras");
  fs.mkdirSync(extra, { recursive: true });
  const guide = [
    "# Handbook",
    "",
    "[Next](Part%202.md#details) · [Here](#appendix) · [Portal](Map.mmd)",
    "",
    "[[Handbook/Extras/Guide|Other guide]] · [[Remote note]] · [[Tour.kmd|Play]]",
    "",
    "[Route](/preview?file=Handbook%2FPart%202.md) · [Missing](Missing.md)",
    "",
    "[Website](https://example.org/guide.md) · [Invalid](../../Private.md)",
    "",
    "`[[Code]]`",
    "",
    "```mermaid",
    "flowchart LR",
    "  A --> B",
    '  click A "Part%202.md"',
    "```",
    "",
    "Text\n\n".repeat(35),
    "## Appendix",
  ].join("\n");
  const part =
    "# Part 2\n\n" + "Text\n\n".repeat(35) + "## Details\n\n[Back](./Guide.md)";
  fs.writeFileSync(path.join(docs, "Guide.md"), guide);
  fs.writeFileSync(
    path.join(extra, "Guide.md"),
    "# Second guide\n\n[[../Guide|Go back]]",
  );
  fs.writeFileSync(path.join(extra, "Remote note.markdown"), "# Remote");
  fs.writeFileSync(path.join(docs, "Part 2.md"), part);
  fs.writeFileSync(
    path.join(docs, "Tour.kmd"),
    require("../ui/kermode.json")["Login walkthrough"].replace(
      'walkthrough "Successful login"',
      'click ui "Guide.md"\nwalkthrough "Successful login"',
    ),
  );
  fs.writeFileSync(
    path.join(docs, "Map.mmd"),
    'flowchart LR\n  A[Start] --> B[More]\n  click A "Guide.md"',
  );
  const missing = path.join(docs, "Missing.md");
  if (fs.existsSync(missing)) fs.unlinkSync(missing);
  const p = await browser.newPage({ viewport: { width: 1180, height: 740 } });
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  p.setDefaultTimeout(8000);
  const tree = (file) => p.locator('#fileEntries [data-path="' + file + '"]');
  const preview = p.locator(".filePane:visible");
  const tabs = p.locator('#previewTabs [role="tab"]');
  const tab = (file) =>
    p.getByRole("tab", { name: "Handbook/" + file, exact: true });
  const link = (name) => preview.getByRole("link", { name, exact: true });
  const loaded = async (file, selector) => {
    await p.waitForSelector(
      '#previewTabs [aria-selected="true"][title="Handbook/' + file + '"]',
    );
    await preview.locator(selector).first().waitFor();
    await p.waitForSelector(".filePane:visible:not([aria-busy])");
    assert.equal(await p.textContent("#previewPath"), "Handbook/" + file);
    assert.equal(new URL(p.url()).searchParams.get("file"), "Handbook/" + file);
    assert(!(await p.isVisible("#editorPage")));
  };
  await p.goto(url + "/files");
  await p.waitForSelector("#previewWelcome:visible");
  assert.equal(await tree("Handbook/Guide.md").count(), 0);
  await tree("Handbook").press("ArrowRight");
  await tree("Handbook/Extras").waitFor();
  assert.equal(await tree("Handbook").getAttribute("aria-expanded"), "true");
  await tree("Handbook").press("ArrowRight");
  assert.equal(
    await p.evaluate(() => document.activeElement.dataset.path),
    "Handbook/Extras",
  );
  await tree("Handbook/Extras").press("ArrowLeft");
  assert.equal(
    await p.evaluate(() => document.activeElement.dataset.path),
    "Handbook",
  );
  await p.click("#collapseFolders");
  await p.fill("#fileFilter", "guide.md");
  await tree("Handbook/Extras/Guide.md").waitFor();
  await tree("Handbook/Guide.md").click();
  await loaded("Guide.md", "#handbook");
  assert.equal(
    await tree("Handbook/Guide.md").getAttribute("aria-selected"),
    "true",
  );
  assert.equal(await preview.locator("code a").count(), 0);
  assert.equal(await preview.locator('a[href*="Private"]').count(), 0);
  assert.equal(await link("Website").getAttribute("target"), "_blank");
  await link("Here").click();
  await p.waitForFunction(
    () => document.querySelector(".filePane:not([hidden])").scrollTop > 0,
  );
  assert.equal(await tabs.count(), 1);
  await link("Next").click();
  await loaded("Part 2.md", "#details");
  assert.equal(new URL(p.url()).hash, "#details");
  assert((await preview.evaluate((el) => el.scrollTop)) > 0);
  await link("Back").click();
  await loaded("Guide.md", "#handbook");
  await link("Route").click();
  await loaded("Part 2.md", "#part-2");
  assert.equal(await tabs.count(), 2);
  await p.goBack();
  await loaded("Guide.md", "#handbook");
  await link("Other guide").click();
  await loaded("Extras/Guide.md", "#second-guide");
  assert.notEqual(
    await tab("Guide.md").textContent(),
    await tab("Extras/Guide.md").textContent(),
  );
  await link("Go back").click();
  await loaded("Guide.md", "#handbook");
  await link("Remote note").click();
  await loaded("Extras/Remote note.markdown", "#remote");
  await tab("Extras/Remote note.markdown").press("Delete");
  await loaded("Extras/Guide.md", "#second-guide");
  await tab("Extras/Guide.md").press("Home");
  await loaded("Guide.md", "#handbook");
  assert.equal(await tabs.count(), 3);
  await link("Open Handbook/Part 2.md").click();
  await loaded("Part 2.md", "#details");
  await tab("Guide.md").click();
  await link("Portal").click();
  await loaded("Map.mmd", ".fileCanvas svg");
  await link("Open Handbook/Guide.md").click();
  await loaded("Guide.md", "#handbook");
  await link("Play").click();
  await loaded("Tour.kmd", ".walk-all");
  await link("Open Handbook/Guide.md").click();
  await loaded("Guide.md", "#handbook");
  await tab("Tour.kmd").click();
  await loaded("Tour.kmd", ".walk-all");
  await preview.locator('button[title="Next step"]').click();
  const step = await preview.locator(".walk-copy strong").innerText();
  await preview.locator(".play").click();
  await tab("Guide.md").click();
  await tab("Tour.kmd").click();
  await loaded("Tour.kmd", '.play[title="Play"]');
  assert.equal(await preview.locator(".walk-copy strong").innerText(), step);
  await p.click("#editPreview");
  await p.waitForSelector("#source:visible");
  assert.match(await p.inputValue("#source"), /walkthrough/);
  await p.fill("#source", "kermode\nMy -> Draft");
  await p.click("#files");
  await loaded("Tour.kmd", ".walk-all");
  await p.keyboard.press("Control+s");
  assert.match(
    fs.readFileSync(path.join(docs, "Tour.kmd"), "utf8"),
    /walkthrough/,
  );
  await p.click("#editPreview");
  await p.waitForSelector("#source:visible");
  assert.equal(await p.inputValue("#source"), "kermode\nMy -> Draft");
  await p.click("#saveFile");
  await p.waitForFunction(
    () =>
      document.querySelector("#fileState").textContent === "Saved on server",
  );
  await p.click("#files");
  await loaded("Tour.kmd", ".fileCanvas img");
  await preview.locator('[title="Zoom in"]').click();
  assert(
    await preview
      .locator(".fileCanvas")
      .evaluate((el) => el.scrollWidth > el.clientWidth),
  );
  await preview.locator('[title="Fit diagram"]').click();
  await tab("Guide.md").click();
  await link("Missing").click();
  await loaded("Missing.md", ".previewError");
  fs.writeFileSync(missing, "# Found");
  await preview.getByRole("button", { name: "Retry" }).click();
  await loaded("Missing.md", "#found");
  await p.click('[aria-label="Close Handbook/Missing.md"]');
  await loaded("Tour.kmd", ".fileCanvas img");
  const openTabs = await tabs.count();
  await tab("Part 2.md").click();
  await tree("Handbook/Extras/Guide.md").waitFor();
  await p.locator("#fileDivider").press("ArrowRight");
  await p.click("#editPreview");
  await p.waitForSelector("#editor:visible");
  assert.equal(await p.inputValue("#source"), part);
  await p.fill("#source", "# Updated note");
  await p.click("#save");
  await p.waitForSelector("#docTabs .selected:not(.unsaved)");
  await p.click("#files");
  await loaded("Part 2.md", "#updated-note");
  assert.equal(await tabs.count(), openTabs);
  await tree("Handbook/Extras/Guide.md").waitFor();
  await p.reload();
  await loaded("Part 2.md", "#updated-note");
  assert.equal(await tabs.count(), openTabs);
  fs.writeFileSync(path.join(docs, "Part 2.md"), "# Changed on disk");
  await p.click("#reloadPreview");
  await loaded("Part 2.md", "#changed-on-disk");
  assert.equal(
    await p.locator("#fileSidebar").evaluate((el) => el.offsetWidth),
    310,
  );
  await p.click("#toggleFileTree");
  assert(!(await p.isVisible("#fileSidebar")));
  await p.click("#revealFile");
  assert(await tree("Handbook/Part 2.md").isVisible());
  await tree("Handbook/Part 2.md").click();
  await p.setViewportSize({ width: 375, height: 812 });
  await p.click("#toggleFileTree");
  assert(!(await p.isVisible("#fileWorkspace")));
  await tree("Handbook/Guide.md").click();
  await loaded("Guide.md", "#handbook");
  await link("Next").click();
  await loaded("Part 2.md", "#changed-on-disk");
  await p.click("#toggleFileTree");
  await p.click("#returnPreview");
  await loaded("Part 2.md", "#changed-on-disk");
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.deepEqual(errors, []);
  await p.close();
  console.log(
    browser.browserType().name(),
    "workspace tree, linked previews, tab navigation and both editors passed",
  );
}

(async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "kermode-"));
  const root = path.join(tmp, "My diagrams");
  const nested = path.join(root, "Services", "Accounts");
  const file = path.join(nested, "Login.kmd");
  const outside = path.join(tmp, "other");
  const original = "kermode\nA -> B";
  fs.mkdirSync(nested, { recursive: true });
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, "Private.kmd"), original);
  fs.writeFileSync(path.join(root, "ignored.txt"), "keep");
  fs.writeFileSync(path.join(root, "Order.mermaid"), "flowchart LR\nC --> D");
  if (process.platform !== "win32") {
    fs.symlinkSync(outside, path.join(root, "Link"));
    fs.symlinkSync(
      path.join(outside, "Private.kmd"),
      path.join(root, "link.kmd"),
    );
  }
  const exe = process.env.KERMODE_EXE || "./target/debug/kermode";
  const child = spawn(
    exe,
    ["serve", "--no-open", "--port", "0", "--diagrams-dir", root],
    { stdio: ["ignore", "pipe", "inherit"] },
  );
  try {
    const output = createInterface({ input: child.stdout });
    const line = await Promise.race([
      once(output, "line"),
      once(child, "exit").then(() => {
        throw Error("Server exited before startup");
      }),
    ]);
    const url = line[0].match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const send = (action, path, extra = {}, headers = {}) =>
      fetch(url + "/files", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: JSON.stringify({ action, path, ...extra }),
      });
    const list = await (await send("list", "")).json();
    assert.deepEqual(list.entries.map((e) => e.name).sort(), [
      "Order.mermaid",
      "Services",
    ]);
    for (const bad of [
      "../other/Private.kmd",
      "/Private.kmd",
      "Services/../Login.kmd",
      "C:\\other.kmd",
      "Link/Private.kmd",
      "link.kmd",
      "ignored.txt",
      "NUL.kmd",
      "Login.kmd:alt.kmd",
      ".hidden.kmd",
      "Services//login.mmd",
    ]) {
      assert(!(await send("open", bad)).ok, bad);
      if (process.platform !== "win32" || bad !== "link.kmd")
        assert(!(await send("save", bad, { source: "X" })).ok, bad);
    }
    assert(!(await send("list", "", {}, { Origin: "https://example.org" })).ok);
    assert(!(await send("list", "", {}, { "Content-Type": "text/plain" })).ok);
    assert.equal(
      fs.readFileSync(path.join(outside, "Private.kmd"), "utf8"),
      original,
    );
    assert.equal(
      fs.readFileSync(path.join(root, "ignored.txt"), "utf8"),
      "keep",
    );
    fs.copyFileSync(
      path.join(__dirname, "../assets/kermode-bear.png"),
      path.join(root, "Bear.png"),
    );
    assert(!(await send("image", "ignored.txt")).ok);
    assert(!(await send("image", "../Bear.png")).ok);
    assert(!(await send("save", "Bear.png", { source: "" })).ok);
    const newPath = "Services/Accounts/Race.kermode";
    assert((await send("save", newPath, { source: original })).ok);
    const { version } = await (await send("open", newPath)).json();
    const race = await Promise.all(
      ["A", "B"].map((s) =>
        send("save", newPath, { source: original + s, version }),
      ),
    );
    assert.equal(race.filter((r) => r.ok).length, 1);
    console.log("Folder boundaries, file types and simultaneous saves passed");
    for (const engine of process.env.QUICK
      ? [chromium]
      : [chromium, webkit, firefox]) {
      fs.writeFileSync(file, "\ufeff" + original.replace("\n", "\r\n"));
      const browser = await engine.launch();
      try {
        await checkWorkspace(browser, url, root);
        const p = await browser.newPage({
          viewport: { width: 1230, height: 800 },
        });
        const errors = [];
        p.on("pageerror", (e) => errors.push(e.message));
        p.setDefaultTimeout(5500);
        const waitSaved = async () =>
          p.waitForFunction(
            () =>
              document.querySelector("#fileState").textContent ===
                "Saved on server" &&
              !document.querySelector("#saveFile").disabled,
          );
        const click = (sel) => p.click(sel);
        const text = () => p.inputValue("#source");
        const action = async (id, answer) => {
          await click("#fileOptions");
          if (answer !== undefined)
            p.once("dialog", (d) => (answer ? d.accept() : d.dismiss()));
          await click("#" + id);
          await p.waitForFunction(
            () => !document.querySelector("#saveFile").disabled,
          );
        };
        await p.goto(url);
        await p.waitForSelector("#fileBrowser:visible");
        assert(!(await p.isVisible("#editorPage")));
        await click("#backToEditor");
        await p.waitForFunction(
          () => document.querySelector("#live").textContent === "Live",
        );
        const draft = await text();
        assert(await p.isDisabled("#revertFile"));
        assert(await p.isDisabled("#reloadFile"));
        const modified = "kermode\nOne -> Two";
        await p.fill("#source", modified);
        assert.equal(await p.locator("#left #files").count(), 0);
        await click("header a#files");
        await p.waitForSelector("#fileBrowser:visible");
        assert.equal(p.url(), url + "/files");
        assert.equal(await p.isVisible("#editorPage"), false);
        assert.equal(await p.isVisible("#right"), false);
        await click("#backToEditor");
        assert.equal(p.url(), url + "/editor");
        assert.equal(await text(), modified);
        await click("#undo");
        assert.equal(await text(), draft);
        await click("#files");
        await click('.directory:has-text("Services")');
        await click('.directory:has-text("Accounts")');
        await p.waitForSelector('.diagramFile:has-text("Login")');
        await p.goBack();
        await p.waitForSelector('.directory:has-text("Accounts")');
        await p.goForward();
        await p.waitForSelector('.diagramFile:has-text("Login")');
        await p.reload();
        await p.waitForSelector('.diagramFile:has-text("Login")');
        assert.equal(await p.isVisible("#editorPage"), false);
        await p.fill("#fileFilter", "LOGIN");
        await click('.diagramFile:has-text("Login")');
        await p.waitForSelector(".filePane:visible .fileCanvas img");
        assert(!(await p.isVisible("#editorPage")));
        await click("#editPreview");
        await p.waitForSelector("#source:visible");
        assert.equal(p.url(), url + "/editor");
        assert.equal(await text(), original);
        await p.fill("#source", original + "\nB -> C");
        await p.waitForSelector("#docTabs .unsaved");
        await click("#docTabs > div:first-child button");
        assert.equal(await text(), draft);
        await click("#docTabs > div:nth-child(2) button");
        assert.equal(await text(), original + "\nB -> C");
        await p.reload();
        await p.waitForSelector("#docTabs .unsaved");
        // A revert is local, even after a reload of the browser page.
        assert(await p.isEnabled("#reloadFile"));
        await action("revertFile", false);
        assert.equal(await text(), original + "\nB -> C");
        await action("revertFile", true);
        assert.equal(await text(), original);
        assert(await p.isDisabled("#revertFile"));
        await click("#undo");
        assert.equal(await text(), original + "\nB -> C");
        await p.keyboard.press("Control+s");
        await waitSaved();
        assert.equal(
          fs.readFileSync(file, "utf8"),
          "\ufeffkermode\r\nA -> B\r\nB -> C",
        );
        await p.fill("#source", original + "\nC -> D");
        const onDisk = "kermode\nA -> External";
        fs.writeFileSync(file, onDisk);
        await action("revertFile", true);
        assert.equal(await text(), original + "\nB -> C");
        assert.equal(fs.readFileSync(file, "utf8"), onDisk);
        await click("#undo");
        await action("reloadFile", false);
        assert.equal(await text(), original + "\nC -> D");
        await action("reloadFile", true);
        assert.equal(await text(), onDisk);
        assert(await p.isDisabled("#revertFile"));
        await click("#undo");
        assert.equal(await text(), original + "\nC -> D");
        assert(await p.isEnabled("#revertFile"));
        await click("#redo");
        fs.unlinkSync(file);
        await action("reloadFile");
        assert.match(await p.textContent("#toast"), /Reload failed/);
        assert.equal(await text(), onDisk);
        fs.writeFileSync(file, onDisk);
        await p.fill("#source", onDisk + " -> E");
        await click("#saveFile");
        await waitSaved();
        assert.equal(fs.readFileSync(file, "utf8"), onDisk + " -> E");
        fs.writeFileSync(file, onDisk);
        await action("reloadFile");
        assert.equal(await text(), onDisk);
        // Ignore an outstanding read if more edits arrive before the response.
        let releaseRead;
        const pending = new Promise((resolve) => (releaseRead = resolve));
        await p.route(
          "**/files",
          async (route) => {
            await pending;
            await route.continue();
          },
          { times: 1 },
        );
        await click("#fileOptions");
        await click("#reloadFile");
        await p.fill("#source", original + "\nC -> D");
        releaseRead();
        await p.waitForFunction(
          () => !document.querySelector("#saveFile").disabled,
        );
        assert.equal(await text(), original + "\nC -> D");
        fs.writeFileSync(file, original);

        await click("#saveFile");
        await p.waitForSelector("#fileError:visible");
        assert.match(await p.textContent("#fileError"), /changed on disk/);
        assert.equal(fs.readFileSync(file, "utf8"), original);
        await click("#saveAs");
        await click("#fileSubmit");
        await p.waitForFunction(() =>
          document
            .querySelector("#fileError")
            .textContent.includes("already exists"),
        );
        await click("#fileCancel");
        await click("#newFolder");
        const dir = engine.name() + " diagrams";
        await p.fill("#fileName", dir);
        await click("#fileSubmit");
        await p.waitForSelector(".emptyFolder");
        await click("#saveAs");
        await p.fill("#fileName", "Copy");
        await click("#fileSubmit");
        await waitSaved();
        const copy = path.join(nested, dir, "Copy.kmd");
        assert.equal(fs.readFileSync(copy, "utf8"), original + "\nC -> D");
        await click("#breadcrumbs button:first-child");
        await click('.diagramFile:has-text("Order")');
        await click("#editPreview");
        await p.waitForSelector("#source:visible");
        assert.match(await text(), /^flowchart LR/);
        await p.fill("#source", "flowchart LR\nC --> Edited");
        await click("#saveFile");
        await waitSaved();
        assert.equal(
          fs.readFileSync(path.join(root, "Order.mermaid"), "utf8"),
          "flowchart LR\nC --> Edited",
        );
        await click("#templates");
        await click("#nativeTemplates");
        await click('#list button:has-text("Quick start")');
        assert.equal(await p.textContent("#fileState"), "Browser draft");
        await p.setViewportSize({ width: 375, height: 800 });
        await click("#saveFile");
        await p.waitForSelector("#fileName:visible");
        assert.equal(
          await p
            .locator("#fileBrowser")
            .evaluate((el) => el.scrollWidth <= el.clientWidth),
          true,
        );
        await p.fill("#fileName", engine.name() + ".kmd");
        await click("#fileSubmit");
        await waitSaved();
        assert.equal(
          fs.readFileSync(path.join(root, engine.name() + ".kmd"), "utf8"),
          await text(),
        );
        await click("#backToEditor");
        const upload = (value) => ({
          name: "Local.mmd",
          mimeType: "text/plain",
          buffer: Buffer.from("flowchart LR\nA --> " + value),
        });
        await p.setInputFiles("#file", upload("Original"));
        await p.waitForFunction(() =>
          document.querySelector("#source").value.endsWith("Original"),
        );
        await p.fill("#source", "flowchart LR\nA --> Draft");
        await action("revertFile", true);
        assert.match(await text(), /Original$/);
        await click("#fileOptions");
        const chooser = p.waitForEvent("filechooser");
        await click("#reloadFile");
        await (await chooser).setFiles(upload("New"));
        await p.waitForFunction(
          () => !document.querySelector("#saveFile").disabled,
        );
        assert.match(await text(), /New$/);
        await click("#files");
        if (!(await p.isVisible("#fileSidebar")))
          await click("#toggleFileTree");
        await click("#breadcrumbs button:first-child");
        await click("#collapseFolders");
        await click('.directory:has-text("Services")');
        await click("#newDiagram");
        await p.fill("#fileName", engine.name() + "-api");
        await click("#fileSubmit");
        await p.waitForSelector("#source:visible");
        assert.match(await text(), /^kermode/);
        const api = engine.name() + "-api.kmd";
        assert.equal(
          fs.readFileSync(path.join(root, "Services", api), "utf8"),
          await text(),
        );
        await click("#files");
        await click("#toggleFileTree");
        await click("#newMarkdown");
        const name = "Guide & " + engine.name();
        await p.fill("#fileName", name);
        await click("#fileSubmit");
        await p.waitForSelector("#editor:visible");
        const format = async (value, command, option) => {
          await p.fill("#source", value);
          await p.locator("#source").selectText();
          if (option) await p.selectOption("#" + command, option);
          else await click("#" + command);
        };
        await format("Design\nReview", "tasks");
        assert.equal(await text(), "- [ ] Design\n- [ ] Review");
        await p.waitForSelector("#content li input[type=checkbox]");
        await format("Team\tState\nAPI\tReady", "table");
        await p.waitForSelector("#content td");
        assert.equal(
          await p.locator("#content td").last().textContent(),
          "Ready",
        );
        await format("Back up first", "alertType", "Warning");
        await p.waitForSelector("#content .markdown-alert-warning");
        assert.equal(await text(), "> [!WARNING]\n> Back up first");
        await format("Overview", "heading", "2");
        assert.equal(await text(), "## Overview");
        await format("one\ntwo", "numbered");
        assert.equal(await text(), "1. one\n2. two");
        await format("Extra information", "more", "details");
        await p.waitForSelector("#content details summary");
        await format("", "more", "walkthrough");
        const animation = await text();
        const player = p.locator("#content .markdown-walkthrough").first();
        await player.locator(".play").click();
        await p.waitForFunction(() => {
          const root = document.querySelector(
            ".markdown-walkthrough",
          )?.shadowRoot;
          return Number(root?.querySelector("input[type=range]").value) > 0;
        });
        await player.locator('button[title="Next step"]').click();
        assert.equal(
          await player.locator(".walk-copy strong").textContent(),
          "Read data",
        );
        await p.fill("#source", "Intro\n\n" + animation + "\n\n" + animation);
        await p.waitForSelector(
          "#content .markdown-walkthrough:nth-of-type(2) .play",
        );
        assert.equal(
          await player.locator(".walk-copy strong").textContent(),
          "Read data",
        );
        assert.equal(
          await p.locator("#content .walk-copy strong").last().textContent(),
          "Send request",
        );
        await format("", "table");
        assert.match(await text(), /Column 1/);
        assert.equal(
          await p.getAttribute("header .help-link", "href"),
          "/help#markdown",
        );
        for (const control of [
          "header #files",
          "#reader #preview",
          "#reader #copyLink",
        ]) {
          assert(await p.isVisible(control), control);
        }
        await p.route("https://example.org/logo.png", (route) =>
          route.fulfill({
            path: path.join(root, "Bear.png"),
            contentType: "image/png",
          }),
        );
        const md = [
          "# Setup",
          "",
          "[Edit API](" + api + ")",
          "",
          "```math",
          "a^2",
          "```",
          "",
          "- [x] done",
          "",
          "|A|B|",
          "|-|-|",
          "|1|2|",
          "",
          "~~old~~ https://example.org [^1]",
          "",
          "[^1]: Note",
          "",
          "> [!TIP]",
          "> Read this",
          "",
          "![Mascot](../Bear.png)",
          "![Remote](https://example.org/logo.png)",
          "![API](" + api + ")",
          "",
          "```kermode",
          "kermode",
          "A -> B",
          "```",
          "",
          "```mermaid",
          "flowchart LR",
          "A --> B",
          "```",
          "",
          animation,
          "",
          "<script>alert(1)</script>",
          "",
          '<b style="color:red" onclick="alert(1)">safe</b>',
        ].join("\n");
        await p.fill("#source", md);
        await p.waitForSelector("#content #setup");
        assert.equal(
          await p.locator("#content script, #content [onclick]").count(),
          0,
        );
        // Check the sanitized document separately from the player's styled SVG in its shadow tree.
        assert.equal(
          await p
            .locator("#content")
            .evaluate((el) => el.querySelectorAll("[style]").length),
          0,
        );
        for (const selector of [
          "#setup",
          "math",
          "input:checked",
          "del",
          "a[href^=https]",
          ".footnotes",
          ".markdown-alert-tip",
        ]) {
          assert(await p.locator("#content " + selector).count(), selector);
        }
        await p.waitForFunction(() => {
          const images = [...document.querySelectorAll("#content img")];
          return (
            images.length === 5 && images.every((img) => img.naturalWidth > 0)
          );
        });
        await p.keyboard.press("Control+s");
        await p.waitForFunction(
          () =>
            document.querySelector("#state").textContent === "Saved on server",
        );
        const doc = path.join(root, "Services", name + ".md");
        assert.equal(fs.readFileSync(doc, "utf8"), md);
        const preview = await p.locator("#preview").getAttribute("href");
        await p.fill("#source", "Unsaved first tab");
        await click("#newDoc");
        await p.fill("#fileName", "Notes-" + engine.name());
        await click("#create");
        await p.waitForSelector("#docTabs > div:nth-child(2).selected");
        assert.equal(await text(), "");
        await p.fill("#source", "# Notes");
        await click("#docTabs > div:first-child button:first-child");
        assert.equal(await text(), "Unsaved first tab");
        assert.equal(await p.getAttribute("#preview", "href"), preview);
        await p.reload();
        await p.waitForSelector("#docTabs .selected.unsaved");
        assert.equal(await text(), "Unsaved first tab");
        await click("#docTabs > div:nth-child(2) button:first-child");
        assert.equal(await text(), "# Notes");
        await click("#save");
        await p.waitForSelector("#docTabs .selected:not(.unsaved)");
        assert.equal(
          fs.readFileSync(
            path.join(root, "Services", "Notes-" + engine.name() + ".md"),
            "utf8",
          ),
          "# Notes",
        );
        await click("#docTabs .selected button:last-child");
        assert.equal(await text(), "Unsaved first tab");
        p.once("dialog", (d) => d.dismiss());
        await click("#docTabs .selected button:last-child");
        assert.equal(await text(), "Unsaved first tab");
        await click("#files");
        await p.waitForSelector(".filePane:visible .markdown-body table");
        await click("#toggleFileTree");
        await p.waitForSelector(".markdownFile");
        await click('.markdownFile:has-text("' + name + '")');
        assert(!(await p.isVisible("#editorPage")));
        assert.equal(
          await p.getAttribute("#standalonePreview", "href"),
          preview,
        );
        await p.goto(url + preview);
        assert.equal(p.url(), url + preview);
        await p.reload();
        await p.waitForSelector("#content table");
        assert(!(await p.isVisible("#source")));
        assert(!(await p.isVisible("#docBar")));
        await p.setViewportSize({ width: 1440, height: 900 });
        assert(
          await p
            .locator("#reader")
            .evaluate(
              (reader) =>
                reader.querySelector("#content").offsetWidth ===
                reader.clientWidth,
            ),
          "Saved Markdown preview fills the reader on wide screens",
        );
        await p.setViewportSize({ width: 375, height: 800 });
        await player.locator(".walk-all").click();
        await player.locator(".walk-overview[open]").waitFor();
        await player.locator(".walk-close").click();
        await player.locator('button[title="Next step"]').click();
        assert.equal(
          await player.locator(".walk-copy strong").textContent(),
          "Read data",
        );
        assert(!(await p.isVisible("#mdTools")));
        await p.evaluate(() =>
          Object.defineProperty(navigator, "clipboard", {
            value: {
              writeText: async (text) => {
                window.copied = text;
              },
            },
          }),
        );
        await click("#copyLink");
        assert.equal(await p.evaluate(() => window.copied), url + preview);
        await click('#content a:has-text("Edit API")');
        await p.waitForFunction(
          (name) =>
            document.querySelector("#fileLocation")?.textContent === name,
          "Services/" + api,
        );
        await p.goBack();
        await click("#edit");
        await p.waitForSelector("#source:visible");
        assert.equal(await text(), "Unsaved first tab");
        assert.equal(await p.locator("#docTabs > div").count(), 1);
        p.once("dialog", (d) => d.accept());
        await click("#reload");
        await p.waitForSelector("#docTabs .selected:not(.unsaved)");
        assert.equal(await text(), md);
        fs.writeFileSync(doc, "External");
        await p.fill("#source", "Draft");
        await click("#save");
        await p.waitForSelector("#error:visible");
        assert.equal(await text(), "Draft");
        assert.equal(fs.readFileSync(doc, "utf8"), "External");
        p.once("dialog", (d) => d.accept());
        await click("#reload");
        await p.waitForFunction(
          () => document.querySelector("#source").value === "External",
        );
        assert.deepEqual(errors, []);
        console.log(
          engine.name(),
          "file browsing, drafts, conflicts, Save as and Markdown previews passed",
        );
      } finally {
        await browser.close();
      }
    }
  } finally {
    if (child.pid && child.exitCode === null) {
      child.kill();
      await once(child, "exit");
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
