// Run with KERMODE_EXE pointing at either build. Never touch the user's library.
const { chromium, firefox, webkit } = require("playwright");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createInterface } = require("node:readline");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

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
        assert.equal(p.url(), url + "/");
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
        await p.waitForSelector("#source:visible");
        assert.equal(p.url(), url + "/");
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
        assert.deepEqual(errors, []);
        console.log(
          engine.name(),
          "nested browsing, drafts, saving, conflicts, folders and Save as passed",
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
