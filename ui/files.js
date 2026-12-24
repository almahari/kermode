"use strict";

function setupFiles(studio) {
  const panel = $("fileBrowser"),
    rows = $("fileEntries"),
    crumbs = $("breadcrumbs"),
    filter = $("fileFilter"),
    form = $("fileForm"),
    input = $("fileName"),
    message = $("fileError");
  let folder = "",
    root = "Diagrams",
    entries = [],
    requestId = 0,
    busy = false;
  const join = (name) => (folder ? folder + "/" + name : name);
  const parent = (path) => path.split("/").slice(0, -1).join("/");
  const ext = /\.(kmd|kermode|mmd|mermaid)$/i;
  const glyph = (name) => "<i>" + icon(name) + "</i>";
  function error(text = "") {
    message.textContent = text;
    message.hidden = !text;
    if (text && panel.hidden) toast(text);
  }
  async function requestFile(action, path, fields = {}) {
    const response = await fetch("/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, path, ...fields }),
    });
    if (!response.ok)
      throw Error(
        (await response.text()) || "Could not reach the diagram folder.",
      );
    return response.json();
  }
  function status(doc) {
    const { file, name, source } = doc;
    const dirty = file && file.saved !== source;
    const linked = file && !file.local;
    $("saveCopy").disabled = busy;
    $("revertFile").disabled = busy || !dirty;
    $("reloadFile").disabled = busy || !file;
    $("fileHint").textContent = file
      ? file.path
      : "Open or save a file to enable recovery.";
    $("fileState").textContent = !file
      ? "Browser draft"
      : dirty
        ? "Unsaved changes"
        : file.local
          ? "Local file"
          : "Saved on server";
    $("fileLocation").textContent = file?.path || name || "Untitled";
    $("fileLocation").title = $("fileLocation").textContent;
    $("saveCurrent").hidden = !linked;
    $("saveCurrent").disabled = busy || !dirty;
    $("saveAs").disabled = $("saveFile").disabled = busy;
    $("saveFile").title =
      (linked ? "Save " + file.path : "Save to server folder") +
      " (Ctrl / ⌘ S)";
    $("saveFile").classList.toggle("pendingSave", !!dirty);
  }
  function breadcrumbs() {
    crumbs.replaceChildren();
    let path = "";
    for (const name of [root, ...(folder ? folder.split("/") : [])]) {
      if (crumbs.childElementCount) {
        crumbs.append("›");
        path = path ? path + "/" + name : name;
      }
      const to = path;
      const b = document.createElement("button");
      b.textContent = name;
      b.title = name;
      if (to === folder) b.setAttribute("aria-current", "page");
      b.onclick = () => browse(to);
      crumbs.append(b);
    }
    crumbs.scrollLeft = crumbs.scrollWidth;
  }
  function draw() {
    rows.replaceChildren();
    const q = filter.value.trim().toLowerCase();
    for (const entry of entries) {
      if (!entry.name.toLowerCase().includes(q)) continue;
      const path = join(entry.name);
      const row = document.createElement("button");
      row.className = entry.folder ? "directory" : "diagramFile";
      row.innerHTML = glyph(entry.folder ? "folder" : "page");
      row.title = path;
      const title = document.createElement("span");
      title.textContent = entry.name;
      const tag = document.createElement("small");
      tag.textContent = entry.folder
        ? "Folder"
        : /\.k(md|ermode)$/i.test(entry.name)
          ? "Kermode"
          : "Mermaid";
      if (!studio.active().file?.local && path === studio.active().file?.path)
        row.setAttribute("aria-current", "true");
      row.append(title, tag);
      row.insertAdjacentHTML("beforeend", glyph("next"));
      row.onclick = () => (entry.folder ? browse(path) : open(path));
      rows.append(row);
    }
    if (!rows.childElementCount) {
      const empty = document.createElement("div");
      empty.className = "emptyFolder";
      if (q) empty.innerHTML = glyph("find");
      else {
        const bear = document.createElement("img");
        bear.src = "/bear.png";
        bear.alt = "";
        const title = document.createElement("strong");
        title.textContent = "This folder is empty";
        empty.append(bear, title);
      }
      const note = document.createElement("p");
      note.textContent = q
        ? "No matching files or folders."
        : "Use Save as to add your current diagram or create a new folder.";
      empty.append(note);
      rows.append(empty);
    }
  }
  async function list(path) {
    const id = ++requestId;
    error();
    folder = path;
    breadcrumbs();
    filter.value = "";
    entries = [];
    rows.textContent = "Loading…";
    try {
      const result = await requestFile("list", path);
      if (id !== requestId) return;
      root = result.root || "Diagrams";
      entries = result.entries.sort(
        (a, b) =>
          Number(b.folder) - Number(a.folder) ||
          a.name.localeCompare(b.name, undefined, { numeric: true }),
      );
      breadcrumbs();
      draw();
    } catch (e) {
      if (id === requestId) {
        rows.replaceChildren();
        error(e.message);
      }
    }
  }
  // Both routes share the editor session so a folder visit preserves undo,
  // caret position, the active tool and drafts that only exist in memory.
  function route() {
    const files = location.pathname === "/files";
    const entering = files && panel.hidden;
    panel.hidden = !files;
    $("editorPage").hidden = files;
    $("backToEditor").hidden = !files;
    document.body.classList.toggle("browsing", files);
    document.title = files ? "Files • Kermode" : "Kermode • Diagram editor";
    if (!files) {
      ++requestId;
      $("files").removeAttribute("aria-current");
      layout();
      sync();
      return;
    }
    $("files").setAttribute("aria-current", "page");
    player?.pause();
    if (entering) {
      form.hidden = true;
      $("filesHeading").focus({ preventScroll: true });
      panel.scrollTop = 0;
    }
    status(studio.active());
    let path = "";
    try {
      path = decodeURIComponent(location.hash.slice(1));
    } catch {}
    list(path);
  }
  function navigate(url) {
    if (url !== location.pathname + location.hash)
      history.pushState(null, "", url);
    route();
  }
  function browse(path) {
    navigate("/files" + (path ? "#" + encodeURIComponent(path) : ""));
  }
  function showFiles() {
    const file = studio.active().file;
    browse(file && !file.local ? parent(file.path) : folder);
  }
  for (const link of [$("files"), $("backToEditor")]) {
    link.onclick = (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0)
        return;
      e.preventDefault();
      if (link.id === "backToEditor") navigate("/");
      else if (panel.hidden) showFiles();
      else browse("");
    };
  }
  window.addEventListener("popstate", route);
  async function open(path) {
    if (busy) return;
    const id = ++requestId;
    error();
    try {
      const result = await requestFile("open", path);
      if (id === requestId && !panel.hidden && studio.openFile(path, result)) {
        if ($("editorPage").classList.contains("full")) $("expand").click();
        navigate("/");
        source.focus();
      }
    } catch (e) {
      if (id === requestId) error(e.message);
    }
  }
  function promptName(createFolder) {
    error();
    form.hidden = false;
    form.dataset.action = createFolder ? "mkdir" : "save";
    input.placeholder = createFolder ? "New folder name" : "Diagram filename";
    input.setAttribute("aria-label", input.placeholder);
    const { file, name } = studio.active();
    const suffix = isNative() ? ".kmd" : ".mmd";
    const suggestion =
      (file && ext.test(file.path) && file.path.split("/").pop()) ||
      (name || "Untitled").replace(/[\\/:*?"<>|]/g, "-");
    input.value = createFolder
      ? ""
      : suggestion + (ext.test(suggestion) ? "" : suffix);
    $("fileSubmit").textContent = createFolder ? "Create" : "Save here";
    input.focus();
    input.setSelectionRange(0, Math.max(0, input.value.lastIndexOf(".")));
  }
  async function write(action, path, version) {
    if (busy) return;
    const doc = studio.active(),
      text = doc.source;
    busy = true;
    ++requestId;
    error();
    form.inert = true;
    $("newFolder").disabled = true;
    status(doc);
    try {
      if (action === "mkdir") {
        await requestFile("mkdir", path);
        form.hidden = true;
        if (!panel.hidden) browse(path);
      } else {
        const result = await requestFile("save", path, {
          source: text,
          version,
        });
        doc.file = { path, version: result.version, saved: text };
        if (!version) {
          doc.name = path.split("/").pop().replace(ext, "");
          if (doc === studio.active()) $("name").value = doc.name;
        }
        save();
        toast("Saved " + path);
        form.hidden = true;
        if (!panel.hidden) await list(folder);
      }
    } catch (e) {
      if (panel.hidden && doc === studio.active()) {
        browse(parent(path));
      }
      error(e.message);
    } finally {
      busy = false;
      form.inert = false;
      $("newFolder").disabled = false;
      status(studio.active());
    }
  }
  function saveCurrent(as = false) {
    if (busy) return;
    const doc = studio.active();
    if (!doc.file || doc.file.local || as) {
      if (panel.hidden) showFiles();
      promptName(false);
    } else if (doc.file.saved === doc.source) toast("No unsaved changes");
    else write("save", doc.file.path, doc.file.version);
  }
  async function readLocal(f) {
    if (f.size > 1048576) throw Error("Choose a file under 1 MiB");
    return (await f.text()).replace(/\r\n?/g, "\n");
  }
  // Browser uploads have no server path. Ask for the original file again.
  function reselect(name) {
    return new Promise((resolve, reject) => {
      const picker = document.createElement("input");
      picker.type = "file";
      picker.accept = $("file").accept;
      picker.oncancel = () => resolve(null);
      picker.onchange = () => {
        const file = picker.files[0];
        if (!file) return resolve(null);
        if (file.name !== name)
          return reject(Error("Choose " + name + " to reload this tab."));
        resolve(readLocal(file));
      };
      picker.click();
    });
  }
  async function recover(reload) {
    menus();
    const doc = studio.active(),
      file = doc.file;
    if (!file || busy) return;
    const startVersion = version;
    busy = true;
    status(doc);
    try {
      let text = file.saved,
        revision = file.version;
      if (reload) {
        if (file.local) text = await reselect(file.path);
        else {
          const data = await requestFile("open", file.path);
          text = data.source.replace(/\r\n?/g, "\n");
          revision = data.version;
        }
      }
      if (text === null) return;
      if (
        doc !== studio.active() ||
        doc.file !== file ||
        startVersion !== version ||
        !panel.hidden
      ) {
        toast("The editor changed. Reload cancelled.");
        return;
      }
      const changed = source.value !== text;
      if (
        changed &&
        source.value !== file.saved &&
        !confirm(
          (reload ? "Reload from disk" : "Revert to saved") +
            " and replace unsaved edits to “" +
            file.path +
            "”? You can undo this change.",
        )
      )
        return;
      // Undo restores the draft, but the latest disk revision remains the save target.
      if (reload) doc.file = { ...file, saved: text, version: revision };
      if (changed) {
        const { selectionStart, selectionEnd, scrollTop, scrollLeft } = source;
        source.value = text;
        source.setSelectionRange(selectionStart, selectionEnd);
        source.scrollTop = scrollTop;
        source.scrollLeft = scrollLeft;
        wantedScenario = wantedStep = 0;
        auto = true;
        record();
      } else save();
      toast(reload ? "Reloaded from disk" : "Reverted to saved copy");
    } catch (e) {
      toast("Reload failed. " + e.message);
    } finally {
      busy = false;
      status(studio.active());
    }
  }
  $("saveCopy").onclick = () => {
    menus();
    saveCurrent(true);
  };
  $("revertFile").onclick = () => recover(false);
  $("reloadFile").onclick = () => recover(true);
  $("saveFile").onclick = $("saveCurrent").onclick = () => saveCurrent();
  $("saveAs").onclick = () => saveCurrent(true);
  $("newFolder").onclick = () => promptName(true);
  $("refreshFiles").onclick = () => list(folder);
  filter.oninput = draw;
  $("fileCancel").onclick = () => {
    form.hidden = true;
    error();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    let name = input.value.trim();
    const action = form.dataset.action;
    if (!name || /[\\/]/.test(name))
      return error("Enter a single name inside the selected folder.");
    if (action === "save" && !ext.test(name)) {
      if (/\.[^.]+$/.test(name))
        return error("Use .kmd, .kermode, .mmd or .mermaid");
      name += isNative() ? ".kmd" : ".mmd";
    }
    write(action, join(name));
  };
  document.addEventListener("keydown", (e) => {
    if (
      (e.metaKey || e.ctrlKey) &&
      e.key.toLowerCase() === "s" &&
      !document.querySelector("dialog[open]")
    ) {
      e.preventDefault();
      if (!e.repeat) saveCurrent(e.shiftKey);
    }
    if (!panel.hidden && e.key === "Escape" && !form.hidden)
      $("fileCancel").click();
  });
  return { route, status, readLocal };
}
