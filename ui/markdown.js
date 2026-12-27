"use strict";

const $ = (id) => document.getElementById(id);
let path = new URLSearchParams(location.search).get("file") || "";
let folder;
const editing = location.pathname === "/markdown";
// Standalone previews have no live preview toolbar.
if (!editing) $("edit").before($("copyLink"));
const markdown = /\.(md|markdown)$/i;
const diagram = /\.(kmd|kermode|mmd|mermaid)$/i;
let source = $("source");
const content = $("content");
let saved,
  version,
  busy = false,
  timer;

const tabs = new Map();
const tabKey = "kermode.markdown.tabs.v1";
const draftKey = (file) => "kermode.markdown.draft:" + file;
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
  $("files").href = "/files" + (folder ? "#" + encodeURIComponent(folder) : "");
  $("preview").href = "/preview" + query;
  $("edit").href = "/markdown" + query;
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

// Resolve relative references against the document, never the server's URL space.
function localPath(ref) {
  const parts = ref.startsWith("/") || !folder ? [] : folder.split("/");
  for (const part of ref.split(/[?#]/)[0].split("/")) {
    const name = decodeURIComponent(part);
    if (!name || name === ".") continue;
    if (name === "..") {
      if (!parts.length) throw Error("Outside the project folder");
      parts.pop();
    } else parts.push(name);
  }
  return parts.join("/");
}

function prepareLink(a) {
  const href = a.getAttribute("href").trim();
  if (/^(#|https?:|mailto:|tel:|\/\/)/i.test(href)) return;
  a.removeAttribute("href");
  try {
    const target = localPath(href);
    if (markdown.test(target) || diagram.test(target)) {
      const route = markdown.test(target) ? "/preview" : "/editor";
      a.href =
        route +
        "?file=" +
        encodeURIComponent(target) +
        (href.match(/#.*$/)?.[0] || "");
    }
  } catch {
    /* Ignore malformed references. */
  }
}

async function renderDiagram(text, interactive = false) {
  const response = await fetch("/render", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source: text }),
  });
  if (!response.ok) throw Error(await response.text());
  const data = await response.json();
  if (interactive && data.tours.length) return data;
  // Keep rendered SVG in an image context, isolated from the editor DOM.
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data.svg);
}

async function asset(ref) {
  const file = localPath(ref);
  if (diagram.test(file))
    return renderDiagram((await requestFile("open", file)).source);
  const { mime, data } = await requestFile("image", file);
  return "data:" + mime + ";base64," + data;
}

// Reuse unchanged assets while typing. Drop entries when removed or reloaded.
const cache = new Map();
// A separate shadow tree keeps marker IDs and player styling local to each
// walkthrough. Retain unchanged players while editing surrounding prose.
const players = new Map();
function removePlayers(keep = new Set()) {
  for (const [id, entry] of players) {
    if (keep.has(id)) continue;
    entry.player.pause();
    players.delete(id);
  }
}
window.addEventListener("pagehide", () => {
  for (const { player } of players.values()) player.pause();
});

function loadImage(img, key, load, playerId) {
  const failed = (reason) => {
    const notice = document.createElement("span");
    notice.className = "problem";
    notice.textContent = (img.alt || "Image") + " — " + reason;
    img.replaceWith(notice);
  };
  img.onerror = () => failed("Unable to display image");
  const job = cache.get(key) || load();
  cache.set(key, job);
  job
    .then((result) => {
      if (!img.isConnected) return;
      if (typeof result === "string") {
        img.src = result;
        return;
      }
      const host = document.createElement("div");
      host.className = "markdown-walkthrough";
      const shadow = host.attachShadow({ mode: "open" });
      shadow.append($("walkthroughTemplate").content.cloneNode(true));
      const player = createPlayer(shadow.querySelector(".player"), result);
      players.set(playerId, { host, player });
      img.replaceWith(host);
    })
    .catch((e) => failed(e.message));
}

function decorate(fragment) {
  const slugs = new GFM.Slugger();
  for (const heading of fragment.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    if (!heading.id) heading.id = slugs.slug(heading.textContent);
  }
  for (const input of fragment.querySelectorAll("input")) {
    if (input.type !== "checkbox") input.remove();
    else input.disabled = true;
  }
  for (const p of fragment.querySelectorAll("blockquote > p:first-child")) {
    const first = p.firstChild;
    const match = first?.nodeValue?.match(
      /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\s|$)/i,
    );
    if (!match) continue;
    const type = match[1].toLowerCase();
    p.parentNode.className = "markdown-alert markdown-alert-" + type;
    const title = document.createElement("div");
    title.className = "markdown-alert-title";
    title.textContent = type[0].toUpperCase() + type.slice(1);
    first.nodeValue = first.nodeValue.slice(match[0].length);
    p.before(title);
  }
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    if (!text.parentElement?.closest("pre,code,math"))
      text.data = text.data.replace(/:([\w+-]+):/g, (token, name) =>
        Object.hasOwn(GFM.nameToEmoji, name) ? GFM.nameToEmoji[name] : token,
      );
  }
  for (const a of fragment.querySelectorAll("a[href]")) prepareLink(a);
}

function render() {
  try {
    const fragment = GFM.DOMPurify.sanitize(GFM.parse(source.value), {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: (
        "a abbr b bdi bdo blockquote br caption cite code dd del details div dl dt em " +
        "figcaption figure h1 h2 h3 h4 h5 h6 hr i img input ins kbd li mark ol p pre q " +
        "rp rt ruby s samp section small span strike strong sub summary sup table tbody td tfoot th " +
        "thead tr u ul var wbr math mrow mi mn mo mtext ms mspace msup msub msubsup " +
        "mfrac mroot msqrt mover munder munderover mstyle mtable mtr mtd mpadded mphantom menclose"
      ).split(" "),
      FORBID_CONTENTS: [
        "annotation",
        "script",
        "style",
        "iframe",
        "template",
        "svg",
      ],
      ALLOWED_ATTR: [
        "href",
        "id",
        "class",
        "title",
        "src",
        "alt",
        "width",
        "height",
        "align",
        "open",
        "start",
        "checked",
        "disabled",
        "type",
        "colspan",
        "rowspan",
        "display",
        "mathvariant",
      ],
    });
    decorate(fragment);
    const used = new Set();
    const activePlayers = new Set();
    const occurrences = new Map();
    for (const img of fragment.querySelectorAll("img")) {
      const ref = (img.getAttribute("src") || "").trim();
      if (/^(https?:\/\/|\/\/|data:image\/)/i.test(ref)) continue;
      img.removeAttribute("src");
      used.add(ref);
      loadImage(img, ref, () => asset(ref));
    }
    for (const code of fragment.querySelectorAll("pre > code")) {
      const lang = code.className
        .match(/\blanguage-([^\s]+)/i)?.[1]
        .toLowerCase();
      if (["kermode", "kmd", "mermaid", "mmd"].includes(lang)) {
        const native = lang === "kermode" || lang === "kmd";
        const text =
          native && !/^\s*kermode\b/i.test(code.textContent)
            ? "kermode\n" + code.textContent
            : code.textContent;
        const img = document.createElement("img");
        img.alt = lang + " diagram";
        img.className = "diagram";
        code.parentNode.replaceWith(img);
        const key = "\0" + text;
        used.add(key);
        const occurrence = occurrences.get(key) || 0;
        occurrences.set(key, occurrence + 1);
        const playerId = occurrence + key;
        activePlayers.add(playerId);
        const previous = players.get(playerId);
        if (previous) img.replaceWith(previous.host);
        else loadImage(img, key, () => renderDiagram(text, true), playerId);
      } else if (lang === "math") {
        const block = document.createElement("div");
        block.className = "math-display";
        GFM.renderMath(code.textContent, block);
        code.parentNode.replaceWith(block);
      } else if (lang && GFM.highlight.getLanguage(lang)) {
        code.innerHTML = GFM.highlight.highlight(code.textContent, {
          language: lang,
        }).value;
      }
    }
    for (const key of cache.keys()) if (!used.has(key)) cache.delete(key);
    removePlayers(activePlayers);
    content.replaceChildren(fragment);
  } catch (e) {
    removePlayers();
    content.textContent = "Preview failed. " + e.message;
  }
}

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
  if (!location.hash) return;
  try {
    const target = decodeURIComponent(location.hash.slice(1));
    content.querySelector("#" + CSS.escape(target))?.scrollIntoView();
  } catch {
    /* Ignore a malformed fragment. */
  }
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
    cache.clear();
    removePlayers();
    render();
    if (editing) source.focus();
    source.scrollTop = reload ? 0 : tab.scroll || 0;
    $("reader").scrollTop = reload ? 0 : tab.preview || 0;
    scrollToAnchor();
  } catch (e) {
    if (!version) {
      removePlayers();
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
