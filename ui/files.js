"use strict";

const projectScope =
  new URLSearchParams(location.search).get("workspace") || "main";
const projectKey = (key) =>
  projectScope === "main"
    ? key
    : "project:" + encodeURIComponent(projectScope) + ":" + key;
function projectUrl(path, scope = projectScope) {
  if (scope === "main") return path;
  const url = new URL(path, location.origin);
  url.searchParams.set("workspace", scope);
  return url.pathname + url.search + url.hash;
}
async function requestFile(action, path, fields = {}) {
  const response = await fetch("/files", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, path, workspace: projectScope, ...fields }),
  });
  if (!response.ok)
    throw Error(
      (await response.text()) || "Could not reach the diagram folder.",
    );
  return response.json();
}

function setupFiles(studio) {
  const panel = $("fileBrowser"),
    rows = $("fileEntries"),
    form = $("fileForm"),
    input = $("fileName"),
    message = $("fileError");
  let folder = "",
    requestId = 0,
    visitedEditor = false,
    busy = false;
  const join = (name) => (folder ? folder + "/" + name : name);
  const tree = setupFileTree(browse, previewFile);
  const previews = setupPreviews(previewFile, edit, tree.resolveWiki);
  const sidebar = setupSidebar(previews.pause);
  $("files").href = projectUrl("/files");
  $("backToEditor").href = projectUrl("/editor");
  setupProjects(
    previewFile,
    async (action, path, destination, version) => {
      if (busy) throw Error("Wait for the current save to finish.");
      busy = true;
      try {
        const result = await requestFile(action, path, {
          destination,
          version,
        });
        form.hidden = true;
        if (action !== "duplicate") {
          studio.relocate(path, destination, version, result.version);
          if (isNote(path))
            updateNoteTabs(path, destination, version, result.version);
          previews.remove(path);
        }
        const file = destination || previews.path();
        tree.show(file ? fileParent(file) : folder, file, true, true);
        if (file) previewFile(file, "", { replace: action !== "duplicate" });
        else browse(folder);
        toast(action === "delete" ? "Deleted " + path : "Saved " + destination);
      } finally {
        busy = false;
        status(studio.active());
      }
    },
    (path) => {
      sidebar.showFile();
      previews.split(path);
    },
  );
  function error(text = "") {
    message.textContent = text;
    message.hidden = !text;
    if (text && (panel.hidden || $("fileSidebar").hidden)) toast(text);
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
  // Files and the diagram editor share a page so undo, drafts and the current
  // tool survive navigation. The URL identifies the saved preview and folder.
  function route() {
    const files = location.pathname !== "/editor";
    const entering = files && panel.hidden;
    const params = new URLSearchParams(location.search);
    const path = params.get("file") || "";
    ++requestId;
    panel.hidden = !files;
    $("editorPage").hidden = files;
    $("backToEditor").hidden = !files;
    document.body.classList.toggle("browsing", files);
    if (!files) {
      visitedEditor = true;
      previews.pause();
      $("files").removeAttribute("aria-current");
      document.title = "Kermode • Diagram editor";
      layout();
      sync();
      if (isDiagram(path)) {
        history.replaceState(null, "", projectUrl("/editor"));
        edit(path);
      }
      return;
    }
    $("files").setAttribute("aria-current", "page");
    panel.querySelector(".fileActions").hidden = !visitedEditor;
    player?.pause();
    error();
    status(studio.active());
    const file = isNote(path) || isDiagram(path) ? path : "";
    if (entering || file !== previews.path()) form.hidden = true;
    const reveal =
      entering || file !== previews.path() || !params.has("folder");
    if (file) {
      folder = params.get("folder") ?? fileParent(file);
      if (reveal) sidebar.showFile();
    } else {
      folder = "";
      try {
        folder = decodeURIComponent(location.hash.slice(1));
      } catch {}
      sidebar.showTree();
    }
    if (!form.hidden) updatePrompt();
    document.title = file
      ? fileName(file) + " • Files • Kermode"
      : "Files • Kermode";
    const parent = history.state?.parentDiagram;
    $("parentDiagram").hidden = !parent;
    $("parentDiagram").title = parent ? "Return to " + parent : "";
    $("parentDiagram").onclick = () => history.back();
    previews.show(file, file ? location.hash : "", entering);
    tree.show(folder, file, entering, reveal);
    if (entering && !$("fileSidebar").hidden)
      $("filesHeading").focus({ preventScroll: true });
  }
  function navigate(url, replace = false, state = null) {
    url = projectUrl(url);
    if (url !== location.pathname + location.search + location.hash) {
      if (replace) history.replaceState(state, "", url);
      else history.pushState(state, "", url);
    }
    route();
  }
  function browse(path) {
    const file = previews.path();
    if (file) {
      navigate(
        "/files?file=" +
          encodeURIComponent(file) +
          "&folder=" +
          encodeURIComponent(path),
      );
    } else {
      navigate("/files" + (path ? "#" + encodeURIComponent(path) : ""));
    }
  }
  async function previewFile(
    path,
    hash = "",
    { replace = false, wiki = false, hit = null, nested = false } = {},
  ) {
    if (wiki) {
      const id = ++requestId;
      path = await tree.resolveWiki(path);
      if (id !== requestId || path === undefined) return;
      if (path === null) {
        sidebar.showTree();
        $("fileFilter").focus();
        return;
      }
    }
    navigate(
      path ? "/files?file=" + encodeURIComponent(path) + hash : "/files",
      replace,
      nested ? { parentDiagram: previews.path() } : null,
    );
    if (hit) previews.find(hit);
  }
  function showFiles() {
    const file = studio.active().file;
    if (file && !file.local) previewFile(file.path);
    else if (previews.path()) previewFile(previews.path());
    else browse(folder);
  }
  for (const link of [$("files"), $("backToEditor")]) {
    link.onclick = (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0)
        return;
      e.preventDefault();
      if (link.id === "backToEditor") navigate("/editor");
      else if (panel.hidden) showFiles();
      else sidebar.showTree();
    };
  }
  $("revealFile").onclick = () => {
    const file = previews.path();
    previewFile(file);
    sidebar.showTree();
    tree.show(folder, file, false, true);
    rows.querySelector('[aria-current="true"]')?.focus();
  };
  window.addEventListener("popstate", route);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted && !panel.hidden) {
      tree.show(folder, previews.path(), true);
      previews.refresh();
    }
  });
  function editDiagram(path, data) {
    if (!studio.openFile(path, data)) return;
    if ($("editorPage").classList.contains("full")) $("expand").click();
    navigate("/editor");
    source.focus();
  }
  async function edit(path) {
    if (busy) return;
    if (isNote(path)) {
      location.assign(projectUrl("/markdown?file=" + encodeURIComponent(path)));
      return;
    }
    const id = ++requestId;
    error();
    try {
      const result = await requestFile("open", path);
      if (id === requestId) editDiagram(path, result);
    } catch (e) {
      if (id === requestId) error(e.message);
    }
  }
  function updatePrompt() {
    $("filePrompt").textContent =
      input.placeholder + (folder ? " in " + folder : "");
  }
  function promptName(action) {
    const createFolder = action === "mkdir";
    const doc = action === "markdown";
    error();
    sidebar.showTree();
    form.hidden = false;
    form.dataset.action = action;
    input.placeholder = createFolder
      ? "New folder name"
      : doc
        ? "Markdown filename"
        : "Diagram filename";
    input.setAttribute("aria-label", input.placeholder);
    updatePrompt();
    const { file, name } = studio.active();
    const suffix = isNative() ? ".kmd" : ".mmd";
    const suggestion =
      (file && isDiagram(file.path) && file.path.split("/").pop()) ||
      (name || "Untitled").replace(/[\\/:*?"<>|]/g, "-");
    input.value = doc
      ? "Untitled.md"
      : action === "diagram"
        ? "Untitled.kmd"
        : createFolder
          ? ""
          : suggestion + (isDiagram(suggestion) ? "" : suffix);
    $("fileSubmit").textContent = action !== "save" ? "Create" : "Save here";
    input.focus();
    input.setSelectionRange(0, Math.max(0, input.value.lastIndexOf(".")));
  }
  async function write(action, path, version) {
    if (busy) return;
    const doc = studio.active(),
      text = doc.source;
    busy = true;
    const id = ++requestId;
    error();
    form.inert = true;
    panel.querySelector(".fileHeading").inert = true;
    status(doc);
    try {
      if (action === "mkdir") {
        await requestFile("mkdir", path);
        tree.invalidate(fileParent(path));
        form.hidden = true;
        if (id === requestId && !panel.hidden) browse(path);
      } else if (action === "markdown" || action === "diagram") {
        const source =
          action === "markdown"
            ? ""
            : /\.m(md|ermaid)$/i.test(path)
              ? "flowchart LR\n  A --> B"
              : "kermode\nA -> B";
        const result = await requestFile("save", path, { source });
        form.hidden = true;
        if (id !== requestId || panel.hidden) return;
        if (action === "markdown")
          location.assign(
            projectUrl("/markdown?file=" + encodeURIComponent(path)),
          );
        else editDiagram(path, { ...result, source });
      } else {
        const result = await requestFile("save", path, {
          source: text,
          version,
        });
        doc.file = { path, version: result.version, saved: text };
        if (!version) {
          doc.name = path
            .split("/")
            .pop()
            .replace(/\.[^.]+$/, "");
          if (doc === studio.active()) $("name").value = doc.name;
        }
        save();
        toast("Saved " + path);
        form.hidden = true;
        tree.invalidate(fileParent(path));
        if (!panel.hidden) {
          const current = previews.path() === path;
          previewFile(path);
          if (current) previews.refresh();
        }
      }
    } catch (e) {
      if (panel.hidden && doc === studio.active()) {
        browse(fileParent(path));
        sidebar.showTree();
      }
      error(e.message);
    } finally {
      busy = false;
      form.inert = false;
      panel.querySelector(".fileHeading").inert = false;
      status(studio.active());
    }
  }
  function saveCurrent(as = false) {
    if (busy) return;
    const doc = studio.active();
    if (!doc.file || doc.file.local || as) {
      if (panel.hidden) showFiles();
      promptName("save");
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
  $("newFolder").onclick = () => promptName("mkdir");
  $("newDiagram").onclick = () => promptName("diagram");
  $("newMarkdown").onclick = () => promptName("markdown");
  $("welcomeDiagram").onclick = $("newDiagram").onclick;
  $("welcomeMarkdown").onclick = $("newMarkdown").onclick;
  $("refreshFiles").onclick = () => {
    error();
    tree.show(folder, previews.path(), true);
    previews.refresh();
  };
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
    if (action === "markdown" && !isNote(name)) {
      if (/\.[^.]+$/.test(name)) return error("Use .md or .markdown");
      name += ".md";
    }
    if ((action === "diagram" || action === "save") && !isDiagram(name)) {
      if (/\.[^.]+$/.test(name))
        return error("Use .kmd, .kermode, .mmd or .mermaid");
      name += action === "diagram" || isNative() ? ".kmd" : ".mmd";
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
      if (e.repeat) return;
      if (panel.hidden) saveCurrent(e.shiftKey);
      else if (previews.path())
        toast("Read-only preview. Choose Edit to make changes.");
    }
    if (!panel.hidden && e.key === "Escape" && !form.hidden)
      $("fileCancel").click();
  });
  return { route, status, readLocal };
}
