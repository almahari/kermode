"use strict";

const $ = (id) => document.getElementById(id);
let path = new URLSearchParams(location.search).get("file") || "";
let folder;
const editing = location.pathname === "/markdown";
// Standalone previews have no live preview toolbar.
if (!editing) $("edit").before($("copyLink"));
const markdown = /\.(md|markdown)$/i;
let source = $("source");
const content = $("content");
let saved,
  version,
  busy = false,
  timer;

const tabs = new Map();
const tabKey = projectKey("kermode.markdown.tabs.v1");
const draftKey = (file) => projectKey("kermode.markdown.draft:" + file);
if (editing) {
  try {
    for (const file of JSON.parse(localStorage.getItem(tabKey) || "[]")) {
      if (typeof file === "string" && markdown.test(file))
        tabs.set(file, { dirty: !!localStorage.getItem(draftKey(file)) });
    }
  } catch {}
}

function updatePath() {
  folder = path.split("/").slice(0, -1).join("/");
  const query = "?file=" + encodeURIComponent(path);
  $("files").href = projectUrl("/files" + query);
  $("preview").href = projectUrl("/preview" + query);
  $("edit").href = projectUrl("/markdown" + query);
  $("path").textContent = $("path").title = path;
  document.title = (path || "Markdown") + " • Kermode";
}
updatePath();

function drawTabs() {
  const bar = $("docTabs");
  bar.replaceChildren();
  for (const [file, tab] of tabs) {
    const item = document.createElement("div");
    const select = document.createElement("button");
    select.textContent = file.split("/").pop();
    select.title = file;
    select.onclick = () => switchTab(file);
    select.setAttribute("aria-pressed", file === path);
    item.classList.toggle("selected", file === path);
    item.classList.toggle("unsaved", !!tab.dirty);
    const close = document.createElement("button");
    close.textContent = "×";
    close.title = "Close " + file;
    close.setAttribute("aria-label", close.title);
    close.onclick = () => closeTab(file);
    item.append(select, close);
    bar.append(item);
  }
  bar
    .querySelector(".selected")
    ?.scrollIntoView({ block: "nearest", inline: "nearest" });
}

function persistTabs() {
  try {
    localStorage.setItem(tabKey, JSON.stringify([...tabs.keys()]));
  } catch {
    error("Tab list could not be stored in this browser.");
  }
  drawTabs();
}

function persistDraft() {
  if (!editing || !version) return;
  const tab = tabs.get(path);
  const dirty = saved !== source.value;
  if (tab.dirty !== dirty) {
    tab.dirty = dirty;
    drawTabs();
  }
  try {
    if (dirty)
      localStorage.setItem(
        draftKey(path),
        JSON.stringify({ text: source.value, saved, version }),
      );
    else localStorage.removeItem(draftKey(path));
    tab.storageFailed = false;
  } catch {
    tab.storageFailed = dirty;
    if (dirty) error("Browser storage full. Save before leaving this page.");
  }
}

async function switchTab(file, initialData) {
  if (busy) return;
  if (file === path) {
    if (!version) await openDocument(false, initialData);
    return;
  }
  const previous = tabs.get(path);
  if (previous) {
    Object.assign(previous, {
      source,
      saved,
      version,
      scroll: source.scrollTop,
      preview: $("reader").scrollTop,
    });
  }
  const next = tabs.get(file) || {};
  // Keep each textarea so its selection and native undo stack survive a switch.
  const field = next.source || source.cloneNode(false);
  source.replaceWith(field);
  source = field;
  source.oninput = changed;
  path = file;
  updatePath();
  history.replaceState(null, "", $("edit").href);
  version = undefined;
  await openDocument(false, initialData);
}

async function closeTab(file) {
  if (busy) return;
  const tab = tabs.get(file);
  if (tab.dirty && !confirm("Close " + file + " and discard unsaved changes?"))
    return;
  const index = [...tabs.keys()].indexOf(file);
  tabs.delete(file);
  try {
    localStorage.removeItem(draftKey(file));
  } catch {}
  persistTabs();
  if (file !== path) return;
  if (!tabs.size) {
    location.replace($("files").href);
    return;
  }
  await switchTab([...tabs.keys()][Math.min(index, tabs.size - 1)]);
}

$("newDoc").onclick = () => {
  $("fileName").value = "Untitled.md";
  $("createError").textContent = "";
  $("createDialog").showModal();
  $("fileName").setSelectionRange(0, 8);
};
$("cancel").onclick = () => $("createDialog").close();
$("createForm").onsubmit = async (e) => {
  e.preventDefault();
  let name = $("fileName").value.trim();
  if (
    !name ||
    /[\\/]/.test(name) ||
    (!markdown.test(name) && /\.[^.]+$/.test(name))
  ) {
    $("createError").textContent =
      "Enter a .md or .markdown filename in this folder.";
    return;
  }
  if (!markdown.test(name)) name += ".md";
  const file = folder ? folder + "/" + name : name;
  $("create").disabled = true;
  try {
    const result = await requestFile("save", file, { source: "" });
    $("createDialog").close();
    await switchTab(file, { source: "", version: result.version });
  } catch (e) {
    $("createError").textContent = e.message;
  } finally {
    $("create").disabled = false;
  }
};

function error(message = "") {
  $("error").textContent = message;
  $("error").hidden = !message;
}

const contents = setupContents();
searchShortcut((file) =>
  location.assign(projectUrl("/files?file=" + encodeURIComponent(file))),
);
let reader;
function render() {
  reader.render(source.value);
  contents(content);
}
window.addEventListener("pagehide", () => reader?.pause());

function status() {
  const dirty = source.value !== saved;
  $("docBar").inert = busy;
  $("save").disabled = busy || !version || !dirty;
  $("reload").disabled = busy;
  $("state").textContent = busy
    ? "Working…"
    : dirty
      ? "Unsaved changes"
      : "Saved on server";
}

function scrollToAnchor() {
  reader?.anchor(location.hash);
}
window.addEventListener("hashchange", scrollToAnchor);

async function openDocument(reload = false, initialData) {
  if (busy) return;
  if (
    reload &&
    version &&
    saved !== source.value &&
    !confirm("Replace unsaved changes with the saved copy?")
  )
    return;
  clearTimeout(timer);
  busy = source.readOnly = true;
  status();
  error();
  const tab = tabs.get(path) || {};
  try {
    if (!markdown.test(path))
      throw Error("Choose a .md or .markdown file in Files.");
    let draft;
    if (editing && !reload && !initialData) {
      try {
        draft = JSON.parse(localStorage.getItem(draftKey(path)));
      } catch {}
    }
    if (!reload && !initialData && tab.source && tab.version) {
      saved = tab.saved;
      version = tab.version;
    } else if (draft?.version) {
      source.value = draft.text;
      saved = draft.saved;
      version = draft.version;
    } else {
      const data = initialData || (await requestFile("open", path));
      source.value = data.source;
      source.setSelectionRange(0, 0);
      saved = source.value;
      version = data.version;
    }
    $("editor").hidden =
      $("mdTools").hidden =
      $("docBar").hidden =
      $("live").hidden =
      $("preview").hidden =
      $("save").hidden =
        !editing;
    $("copyLink").hidden = false;
    $("edit").hidden = editing;
    if (editing) {
      tabs.set(path, tab);
      persistTabs();
      persistDraft();
    }
    reader?.pause();
    reader = createMarkdownReader(content, path);
    render();
    if (editing) source.focus();
    source.scrollTop = reload ? 0 : tab.scroll || 0;
    $("reader").scrollTop = reload ? 0 : tab.preview || 0;
    scrollToAnchor();
  } catch (e) {
    if (!version) {
      reader?.pause();
      content.textContent = "Document unavailable";
      $("editor").hidden =
        $("mdTools").hidden =
        $("preview").hidden =
        $("save").hidden =
        $("copyLink").hidden =
          true;
      if (editing && tabs.size) {
        $("docBar").hidden = false;
        drawTabs();
      }
    }
    error(e.message);
  } finally {
    busy = source.readOnly = false;
    status();
  }
}

async function saveDocument() {
  if (!editing || !version || busy || source.value === saved) return;
  const text = source.value;
  busy = true;
  status();
  error();
  try {
    const result = await requestFile("save", path, { source: text, version });
    saved = text;
    version = result.version;
    persistDraft();
  } catch (e) {
    error(e.message + " Copy your edits before reloading.");
  } finally {
    busy = false;
    status();
  }
}

function changed() {
  persistDraft();
  status();
  clearTimeout(timer);
  timer = setTimeout(render, 180);
}
source.oninput = changed;
$("save").onclick = saveDocument;
$("reload").onclick = () => openDocument(true);
$("copyLink").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("preview").href);
    $("copyLink").textContent = "Link copied";
    setTimeout(() => ($("copyLink").textContent = "Copy preview link"), 1800);
  } catch {
    prompt("Copy saved preview link", $("preview").href);
  }
};
// Select the editable part of each insertion and keep the edit in the
// active tab's native undo history.
function insertMarkdown(command, option) {
  if (source.readOnly || !version) return;
  const value = source.value;
  let start = source.selectionStart,
    end = source.selectionEnd;
  let text = value.slice(start, end),
    before = "",
    after = "";
  const inline = {
    bold: ["**", "text", "**"],
    italic: ["*", "text", "*"],
    strike: ["~~", "text", "~~"],
    inlineCode: ["`", "code", "`"],
    link: ["[", "title", "](page.md)"],
    image: ["![", "description", "](image.png)"],
    savedDiagram: ["![", "Diagram", "](diagram.kmd)"],
    math: ["$", "x^2", "$"],
  };
  const blocks = {
    walkthrough: [
      "```kermode\n",
      'kermode\nlayout right\nClient -> API -> Database\n\nwalkthrough "Request" {\n  step "Send request" {\n    flow Client -> API duration 2s\n  }\n  step "Read data" {\n    flow API -> Database duration 2s\n  }\n}',
      "\n```",
    ],
    diagram: ["```kermode\n", "kermode\nA -> B", "\n```"],
    mermaid: ["```mermaid\n", "flowchart LR\n  A --> B", "\n```"],
    codeBlock: ["```\n", "code", "\n```"],
    equation: ["$$\n", "a^2 + b^2 = c^2", "\n$$"],
    details: [
      "<details>\n<summary>Details</summary>\n\n",
      "More information",
      "\n\n</details>",
    ],
  };
  const lists = {
    bullets: () => "- ",
    numbered: (i) => i + 1 + ". ",
    tasks: () => "- [ ] ",
    quote: () => "> ",
  };
  if (inline[command] || blocks[command]) {
    let fallback;
    [before, fallback, after] = inline[command] || blocks[command];
    text ||= fallback;
  } else if (command === "heading" || lists[command]) {
    start = value.slice(0, start).lastIndexOf("\n") + 1;
    if (source.selectionEnd > source.selectionStart && value[end - 1] === "\n")
      end--;
    else {
      const newline = value.indexOf("\n", end);
      end = newline === -1 ? value.length : newline;
    }
    const lines = value.slice(start, end).split("\n");
    const prefix =
      command === "heading"
        ? () => (Number(option) ? "#".repeat(Number(option)) + " " : "")
        : lists[command];
    const remove =
      command !== "heading" &&
      lines.every((line, i) => line.startsWith(prefix(i)));
    const marker =
      command === "heading"
        ? /^#{1,6}\s+/
        : command === "quote"
          ? /^>\s?/
          : /^(?:[-*+] |\d+\. )(?:\[[ xX]\] )?/;
    const result = lines.map((line, i) => {
      const body = line.replace(marker, "");
      if (remove) return body;
      if (!line && lines.length > 1) return "";
      const placeholder =
        {
          heading: option === "0" ? "" : "Heading",
          quote: "Quote",
          tasks: "Task",
        }[command] ?? "Item";
      return prefix(i) + (body || placeholder);
    });
    text = result.join("\n");
    if (!remove && lines.length === 1) {
      before = prefix(0);
      text = text.slice(before.length);
    }
  } else if (command === "alertType") {
    before = "> [!" + option.toUpperCase() + "]\n> ";
    text = (text || "Your message").replace(/\n/g, "\n> ");
  } else if (command === "table") {
    const rows = (text.trim() || "Column 1\tColumn 2\nCell 1\tCell 2")
      .split("\n")
      .map((row) => row.split("\t"));
    const width = rows.reduce((max, row) => Math.max(max, row.length), 2);
    if (width * (rows.length + 1) > 250000) {
      error(
        "This table would exceed the file size limit. Select a smaller range.",
      );
      return;
    }
    if (rows.length === 1) rows.push([]);
    rows.splice(1, 0, Array(width).fill("---"));
    const table = rows
      .map(
        (row) =>
          "| " +
          Array.from({ length: width }, (_, i) =>
            (row[i] || "").replaceAll("|", "\\|"),
          ).join(" | ") +
          " |",
      )
      .join("\n");
    before = "| ";
    text = rows[0][0].replaceAll("|", "\\|");
    after = table.slice(before.length + text.length);
  } else if (command === "rule") {
    before = (text ? text + "\n\n" : "") + "---\n\n";
    text = "";
  } else if (command === "footnote") {
    let n = 1;
    while (value.includes("[^" + n + "]")) n++;
    // Keep the reference inline and place its definition after the document.
    before = text + "[^" + n + "]" + value.slice(end) + "\n\n[^" + n + "]: ";
    end = value.length;
    text = "Footnote text";
  } else return;
  if (blocks[command] || ["table", "alertType", "rule"].includes(command)) {
    const left = value.slice(0, start),
      right = value.slice(end);
    if (left && !left.endsWith("\n\n"))
      before = (left.endsWith("\n") ? "\n" : "\n\n") + before;
    if (right && !right.startsWith("\n\n") && command !== "rule")
      after += right.startsWith("\n") ? "\n" : "\n\n";
  }
  source.focus();
  source.setSelectionRange(start, end);
  const insertion = before + text + after;
  if (!document.execCommand("insertText", false, insertion)) {
    source.setRangeText(insertion);
    changed();
  }
  source.setSelectionRange(
    start + before.length,
    start + before.length + text.length,
  );
}

for (const button of $("mdTools").querySelectorAll("button")) {
  button.onclick = () => insertMarkdown(button.id);
}
for (const menu of $("mdTools").querySelectorAll("select")) {
  menu.onchange = () => {
    insertMarkdown(menu.id === "more" ? menu.value : menu.id, menu.value);
    menu.selectedIndex = 0;
  };
}
document.addEventListener("keydown", (e) => {
  if (!editing || $("createDialog").open || !(e.metaKey || e.ctrlKey)) return;
  const action = { s: "save", b: "bold", i: "italic", k: "link" }[
    e.key.toLowerCase()
  ];
  if (action) {
    e.preventDefault();
    $(action).click();
  }
});
window.addEventListener("beforeunload", (e) => {
  if (editing && [...tabs.values()].some((tab) => tab.storageFailed)) {
    e.preventDefault();
    e.returnValue = true;
  }
});
openDocument();
