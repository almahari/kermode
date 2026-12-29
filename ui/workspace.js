"use strict";

const fileName = (path) => path.split("/").pop();
const fileParent = (path) => path.split("/").slice(0, -1).join("/");
const fileIcon = (path) => (isNote(path) ? "page" : "diagram");

// Markdown editing uses a separate page. Only persist navigation and layout
// for this browser tab, never document contents or editor drafts.
function workspaceSetting(name, snapshot) {
  const key = projectKey("kermode.files.v1." + name);
  window.addEventListener("pagehide", () => {
    try {
      sessionStorage.setItem(key, JSON.stringify(snapshot()));
    } catch {
      /* The current workspace still works when storage is unavailable. */
    }
  });
  try {
    return JSON.parse(sessionStorage.getItem(key));
  } catch {
    return null;
  }
}

function fileButton(parent, name, label, click) {
  const button = document.createElement("button");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = '<i aria-hidden="true">' + icon(name) + "</i>";
  button.onclick = click;
  parent.append(button);
  return button;
}

// Load the Markdown bundle only when a note is opened. Each tab has a
// separate shadow root so heading IDs and document styles stay in the note.
let markdownReady;
function loadMarkdown() {
  if (!markdownReady)
    markdownReady = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/gfm.min.js";
      script.onload = resolve;
      script.onerror = () => {
        markdownReady = null;
        reject(Error("Could not load the Markdown renderer."));
      };
      document.head.append(script);
    });
  return markdownReady;
}

async function previewNote(pane, path, source, open) {
  const host = document.createElement("div");
  const shadow = host.attachShadow({ mode: "open" });
  const sheets = ["/gfm.min.css", "/reader.css"].map(
    (url) =>
      new Promise((resolve, reject) => {
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = url;
        link.onload = resolve;
        link.onerror = () => reject(Error("Could not load preview styles."));
        shadow.append(link);
      }),
  );
  const article = document.createElement("article");
  article.className = "markdown-body";
  article.id = "content";
  shadow.append(article);
  pane.replaceChildren(host);
  await Promise.all([loadMarkdown(), ...sheets]);
  if (!host.isConnected) return;
  const reader = createMarkdownReader(article, path, open);
  reader.render(source);
  return reader;
}

async function previewDiagram(pane, path, source, open) {
  const result = await renderDiagram(source, {
    interactive: true,
    links: true,
  });
  if (!pane.isConnected) return;
  const makeLink = diagramLinks(path, open, result.scene?.fileLinks);
  if (result.tours?.length) {
    const host = document.createElement("div");
    host.className = "fileWalkthrough";
    pane.replaceChildren(host);
    return mountWalkthrough(host, result, makeLink);
  }
  const canvas = document.createElement("div");
  canvas.className = "fileCanvas";
  const img =
    typeof result === "string" ? new Image() : document.createElement("div");
  if (typeof result === "string") {
    img.alt = fileName(path);
    img.src = result;
  } else mountLinkedDiagram(img, result, makeLink);
  const controls = document.createElement("div");
  controls.className = "fileZoom";
  let zoom = 1;
  function resize(factor) {
    zoom = Math.max(1, Math.min(8, factor));
    img.style.width = img.style.height = zoom * 100 + "%";
    minus.disabled = zoom <= 1;
    plus.disabled = zoom >= 8;
    canvas.scrollLeft = (canvas.scrollWidth - canvas.clientWidth) / 2;
    canvas.scrollTop = (canvas.scrollHeight - canvas.clientHeight) / 2;
  }
  const minus = fileButton(controls, "minus", "Zoom out", () =>
    resize(zoom / 1.25),
  );
  fileButton(controls, "fit", "Fit diagram", () => resize(1));
  const plus = fileButton(controls, "plus", "Zoom in", () =>
    resize(zoom * 1.25),
  );
  canvas.append(img);
  pane.replaceChildren(canvas, controls);
  resize(1);
}

function setupPreviews(open, edit, resolveWiki) {
  const bar = $("previewTabs"),
    panes = $("previewPanes");
  const tabs = new Map();
  const restored = workspaceSetting("tabs", () => [...tabs.keys()]);
  const contents = setupContents();
  let active,
    side,
    serial = 0;
  function closeSplit() {
    if (side) {
      side.load = null;
      side.view?.pause();
      side.pane.replaceChildren();
      side.pane.removeAttribute("aria-busy");
      side = null;
    }
    $("sidePreview").hidden = true;
    $("splitView").setAttribute("aria-pressed", "false");
  }
  function split(path, hash = "") {
    if (!active) open(path, hash);
    if (path === active.path && !side)
      return projectSearch((p) => split(p), active.path);
    closeSplit();
    $("sidePreview").hidden = false;
    $("splitView").setAttribute("aria-pressed", "true");
    $("sideTitle").textContent = $("sideTitle").title = path;
    side = { path, hash, pane: $("sidePane") };
    load(side, true);
  }
  $("splitView").onclick = () => {
    if (side) closeSplit();
    else projectSearch((p) => split(p), active.path);
  };
  $("closeSplit").onclick = closeSplit;
  $("swapPreview").onclick = () => {
    const previous = active.path;
    const target = side.path;
    closeSplit();
    open(target);
    split(previous);
  };
  function remove(path) {
    if (side?.path === path) closeSplit();
    const tab = tabs.get(path);
    if (!tab) return;
    tab.view?.pause();
    tab.item.remove();
    tab.pane.remove();
    tabs.delete(path);
    if (tab === active) active = null;
    labelTabs();
  }
  function revealTab() {
    if (bar.clientWidth)
      active?.item.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  new ResizeObserver(revealTab).observe(bar);
  function labelTabs() {
    const counts = new Map();
    for (const path of tabs.keys()) {
      const name = fileName(path);
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    for (const tab of tabs.values()) {
      const name = fileName(tab.path);
      tab.label.textContent = counts.get(name) === 1 ? name : tab.path;
      tab.button.tabIndex =
        (active || tabs.values().next().value) === tab ? 0 : -1;
    }
  }
  function pause() {
    active?.view?.pause();
    side?.view?.pause();
  }
  window.addEventListener("pagehide", pause);
  function close(tab) {
    const paths = [...tabs.keys()];
    const index = paths.indexOf(tab.path);
    const focused = tab.item.contains(document.activeElement);
    tabs.delete(tab.path);
    tab.view?.pause();
    tab.item.remove();
    tab.pane.remove();
    if (active === tab)
      open(paths[index + 1] || paths[index - 1] || "", "", { replace: true });
    else labelTabs();
    if (focused) (active?.button || $("fileFilter")).focus();
  }
  function add(path) {
    const id = "filePreview-" + ++serial;
    const item = document.createElement("div");
    item.className = "previewTab";
    const pane = document.createElement("div");
    pane.className = "filePane";
    pane.hidden = true;
    pane.id = id;
    pane.tabIndex = 0;
    pane.setAttribute("role", "tabpanel");
    pane.setAttribute("aria-labelledby", id + "-tab");
    const button = fileButton(item, fileIcon(path), path, () => open(path));
    button.id = id + "-tab";
    button.tabIndex = -1;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", id);
    button.setAttribute("aria-selected", "false");
    const name = document.createElement("span");
    name.textContent = fileName(path);
    button.append(name);
    const tab = { path, button, item, pane, label: name };
    fileButton(item, "close", "Close " + path, () => close(tab)).tabIndex = -1;
    item.onauxclick = (e) => {
      if (e.button === 1) close(tab);
    };
    button.onkeydown = (e) => {
      const all = [...tabs.values()];
      const i = all.indexOf(tab);
      const next = {
        ArrowLeft: (i + all.length - 1) % all.length,
        ArrowRight: (i + 1) % all.length,
        Home: 0,
        End: all.length - 1,
      }[e.key];
      if (e.key === "Delete") close(tab);
      else if (all[next]) {
        e.preventDefault();
        all[next].button.click();
        all[next].button.focus();
      }
    };
    bar.append(item);
    panes.append(pane);
    tabs.set(path, tab);
    return tab;
  }
  if (Array.isArray(restored)) {
    for (const path of restored) {
      if (
        typeof path === "string" &&
        (isNote(path) || isDiagram(path)) &&
        !tabs.has(path)
      )
        add(path);
    }
  }
  // A refresh may overtake an open, or finish after its tab has closed.
  async function load(tab, force) {
    const { path, pane } = tab;
    const token = (tab.load = {});
    pane.setAttribute("aria-busy", "true");
    if (!tab.version) pane.textContent = "Loading…";
    try {
      const data = await requestFile("open", path);
      if (tab.load !== token || !pane.isConnected) return;
      if (force || tab.version !== data.version) {
        tab.view?.pause();
        tab.view = null;
        tab.version = null;
        pane.scrollTop = 0;
        const body = document.createElement("div");
        body.className = "previewBody";
        pane.replaceChildren(body);
        const follow =
          tab === side
            ? async (file, hash, options) => {
                const target = options?.wiki ? await resolveWiki(file) : file;
                if (target && side === tab) split(target, hash);
              }
            : open;
        const view = isNote(path)
          ? await previewNote(body, path, data.source, follow)
          : await previewDiagram(body, path, data.source, follow);
        if (tab.load !== token || !pane.isConnected) return;
        tab.view = view;
        tab.version = data.version;
      }
      if ((active === tab || side === tab) && tab.hash)
        tab.view?.anchor?.(tab.hash);
    } catch (e) {
      if (tab.load !== token || !pane.isConnected) return;
      tab.view?.pause();
      tab.view = null;
      tab.version = null;
      const notice = document.createElement("div");
      notice.className = "previewError";
      notice.setAttribute("role", "alert");
      const title = document.createElement("strong");
      title.textContent = "Preview unavailable";
      const detail = document.createElement("p");
      detail.textContent = e.message;
      notice.append(title, detail);
      const retry = fileButton(notice, "refresh", "Retry", () =>
        load(tab, true),
      );
      retry.append("Retry");
      pane.replaceChildren(notice);
    } finally {
      if (tab.load === token) {
        tab.load = null;
        if (active === tab) {
          contents(tab.view?.content);
          if (tab.version && tab.hit) find(tab.hit);
        }
        pane.removeAttribute("aria-busy");
      }
    }
  }
  function show(path, hash, recheck) {
    const next = path ? tabs.get(path) || add(path) : null;
    const switching = active !== next;
    if (switching && active) {
      active.hit = null;
      active.view?.pause();
      active.pane.hidden = true;
      active.button.setAttribute("aria-selected", "false");
      active.button.tabIndex = -1;
    }
    active = next;
    contents(active?.view?.content);
    if (!active) closeSplit();
    labelTabs();
    $("previewTools").hidden = !active;
    $("previewWelcome").hidden = !!active;
    $("returnPreview").hidden = !active;
    if (!active) return;
    active.pane.hidden = false;
    active.button.setAttribute("aria-selected", "true");
    revealTab();
    $("previewPath").textContent = $("previewPath").title = path;
    const standalone = $("standalonePreview");
    standalone.hidden = !isNote(path);
    standalone.href = projectUrl(
      "/preview?file=" + encodeURIComponent(path) + hash,
    );
    active.hash = hash;
    if (recheck || (!active.load && (switching || !active.version)))
      load(active, false);
    else if (hash) active.view?.anchor?.(hash);
  }
  function find(hit) {
    if (!active) return;
    if (active.load) {
      active.hit = hit;
      return;
    }
    active.hit = null;
    const view = active.view;
    const text = hit.term.toLowerCase();
    if (view?.content) {
      const walker = document.createTreeWalker(
        view.content,
        NodeFilter.SHOW_TEXT,
      );
      let found;
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!node.data.toLowerCase().includes(text)) continue;
        found = node.parentElement;
        if (--hit.occurrence <= 0) break;
      }
      found?.scrollIntoView({ block: "center" });
      found?.animate(
        [{ backgroundColor: "#ffde87" }, { backgroundColor: "transparent" }],
        1800,
      );
    } else if (view?.jump && hit.step >= 0) {
      view.choose(hit.scenario);
      view.jump(hit.step);
    }
    toast("Line " + hit.number + " · " + hit.term);
  }
  function refresh() {
    if (side) load(side, true);
    if (active) load(active, true);
  }
  $("reloadPreview").onclick = refresh;
  $("editPreview").onclick = () => edit(active.path);
  return {
    show,
    pause,
    refresh,
    split,
    remove,
    find,
    path: () => active?.path || "",
  };
}

// Fetch folders as they expand. Search and unqualified wiki links share the cache.
function setupFileTree(browse, open) {
  const rows = $("fileEntries"),
    crumbs = $("breadcrumbs"),
    filter = $("fileFilter"),
    status = $("treeStatus");
  const restored = workspaceSetting("folders", () => [...expanded]);
  const expanded = new Set(Array.isArray(restored) ? restored : []),
    directories = new Map();
  let folder = "",
    selected = "",
    cursor = "",
    reveal = false,
    frame;
  let searchTimer,
    searchId = 0;

  function directory(path) {
    if (directories.has(path)) return directories.get(path);
    const dir = {};
    directories.set(path, dir);
    dir.ready = requestFile("list", path)
      .then((result) => {
        if (directories.get(path) !== dir) return;
        dir.entries = result.entries.sort(
          (a, b) =>
            Number(b.folder) - Number(a.folder) ||
            a.name.localeCompare(b.name, undefined, { numeric: true }),
        );
      })
      .catch((e) => (dir.error = e.message));
    return dir;
  }

  function breadcrumbs() {
    crumbs.replaceChildren();
    let path = "";
    for (const name of ["Files", ...(folder ? folder.split("/") : [])]) {
      if (crumbs.childElementCount) {
        crumbs.append("›");
        path = path ? path + "/" + name : name;
      }
      const to = path;
      const b = document.createElement("button");
      b.textContent = name;
      b.title = to || name;
      b.dataset.folder = to;
      if (to === folder) b.setAttribute("aria-current", "page");
      b.onclick = () => browse(to);
      crumbs.append(b);
    }
    crumbs.scrollLeft = crumbs.scrollWidth;
  }

  function toggle(path) {
    if (filter.value || !expanded.has(path)) browse(path);
    else {
      expanded.delete(path);
      browse(fileParent(path));
    }
  }
  function focus(item) {
    if (!item) return;
    cursor = item.dataset.path;
    rows.querySelector('[tabindex="0"]')?.setAttribute("tabindex", "-1");
    item.tabIndex = 0;
    item.focus();
  }

  function draw() {
    const focused = rows.contains(document.activeElement);
    const fragment = document.createDocumentFragment();
    const q = filter.value.trim().toLowerCase();
    const visible = new Map();
    let found = 0;
    function notice(message, depth, cls = "") {
      const text = document.createElement("div");
      text.className = "treeNotice " + cls;
      text.textContent = message;
      text.style.setProperty("--depth", depth);
      fragment.append(text);
    }
    function visit(path, depth) {
      const dir = q ? directories.get(path) : directory(path);
      if (!dir?.entries) {
        if (!q) {
          if (!dir.error && !dir.observed) {
            dir.observed = true;
            dir.ready.then(() => {
              if (directories.get(path) !== dir || filter.value) return;
              cancelAnimationFrame(frame);
              frame = requestAnimationFrame(draw);
            });
          }
          notice(
            dir?.error || "Loading…",
            depth,
            dir?.error ? "treeError" : "",
          );
        }
        return;
      }
      if (!q && !dir.entries.length)
        notice("This folder is empty", depth, "emptyFolder");
      for (const entry of dir.entries) {
        const child = path ? path + "/" + entry.name : entry.name;
        const match = !q || entry.name.toLowerCase().includes(q);
        const showChildren = entry.folder && (q || expanded.has(child));
        if (!match && !showChildren) continue;
        const button = document.createElement("button");
        button.className = entry.folder
          ? "directory"
          : isNote(child)
            ? "markdownFile"
            : "diagramFile";
        button.dataset.path = child;
        button.title = child;
        button.style.setProperty("--depth", depth);
        button.setAttribute("role", "treeitem");
        button.setAttribute("aria-level", depth + 1);
        button.tabIndex = -1;
        if (entry.folder) {
          button.setAttribute("aria-expanded", !!showChildren);
          button.classList.toggle("currentFolder", child === folder);
          button.innerHTML =
            '<i class="chevron" aria-hidden="true">' + icon("next") + "</i>";
        } else {
          button.setAttribute("aria-selected", child === selected);
          if (child === selected) button.setAttribute("aria-current", "true");
        }
        button.insertAdjacentHTML(
          "beforeend",
          '<i aria-hidden="true">' +
            icon(entry.folder ? "folder" : fileIcon(child)) +
            "</i>",
        );
        const label = document.createElement("span");
        label.textContent = entry.name;
        button.append(label);
        if (!entry.folder) {
          button.draggable = true;
          const more = document.createElement("span");
          more.className = "fileMore";
          more.title = "File actions";
          more.setAttribute("aria-hidden", "true");
          button.append(more);
        } else button.dataset.folder = child;
        button.onclick = () => {
          cursor = child;
          if (entry.folder) toggle(child);
          else open(child);
        };
        fragment.append(button);
        visible.set(child, button);
        const before = found;
        if (showChildren) visit(child, depth + 1);
        if (match) found++;
        else if (before === found) {
          button.remove();
          visible.delete(child);
        }
      }
    }
    visit("", 0);
    if (q && !found) notice("No matching files or folders.", 0);
    rows.replaceChildren(fragment);
    const chosen =
      visible.get(cursor) ||
      visible.get(selected) ||
      visible.get(folder) ||
      visible.values().next().value;
    if (chosen) {
      chosen.tabIndex = 0;
      if (focused) focus(chosen);
    }
    if (reveal && visible.has(selected)) {
      visible.get(selected).scrollIntoView({ block: "nearest" });
      reveal = false;
    }
    $("collapseFolders").disabled = !expanded.size && !q;
    breadcrumbs();
  }
  async function walk(id, visit) {
    // Limit parallel requests and stop when the query or folder changes.
    const pending = [""];
    let skipped = false;
    while (pending.length) {
      const paths = pending.splice(0, 4);
      await Promise.all(paths.map((path) => directory(path).ready));
      if (id !== searchId) return;
      for (const path of paths) {
        const dir = directories.get(path);
        if (!dir?.entries) {
          skipped = true;
          continue;
        }
        visit?.(path, dir.entries);
        for (const entry of dir.entries) {
          if (entry.folder)
            pending.push(path ? path + "/" + entry.name : entry.name);
        }
      }
    }
    return skipped;
  }
  async function search() {
    const id = ++searchId;
    clearTimeout(searchTimer);
    status.textContent = "";
    if (!filter.value.trim()) {
      draw();
      return;
    }
    status.textContent = "Searching…";
    const skipped = await walk(id);
    if (id !== searchId) return;
    draw();
    status.textContent = skipped ? "Some folders could not be searched." : "";
  }
  async function resolveWiki(path) {
    const id = ++searchId;
    clearTimeout(searchTimer);
    const wanted = fileName(path);
    const matches = [];
    function collect(parent, entries) {
      for (const entry of entries) {
        if (entry.folder) continue;
        const name = entry.name.toLowerCase();
        if (
          name === wanted.toLowerCase() ||
          name === wanted.toLowerCase().replace(/\.md$/, ".markdown")
        )
          matches.push(parent ? parent + "/" + entry.name : entry.name);
      }
    }
    const parent = fileParent(path);
    const here = directory(parent);
    await here.ready;
    if (id !== searchId) return;
    collect(parent, here.entries || []);
    if (matches.includes(path)) return path;
    if (!matches.length) {
      status.textContent = "Finding " + wanted + "…";
      await walk(id, collect);
      if (id !== searchId) return;
      status.textContent = "";
    }
    if (matches.length < 2) return matches[0] || path;
    // Leave ambiguous matches in the tree for the reader to choose from.
    filter.value = wanted.replace(/\.md$/i, "");
    draw();
    status.textContent = "Several files match. Choose one from the tree.";
    return null;
  }
  filter.oninput = () => {
    ++searchId;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(search, 120);
  };
  filter.onkeydown = (event) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focus(rows.querySelector("button"));
    }
  };

  rows.onkeydown = (event) => {
    const items = [...rows.querySelectorAll("button")];
    const i = items.indexOf(event.target);
    if (i < 0) return;
    const current = items[i],
      path = current.dataset.path;
    switch (event.key) {
      case "ArrowUp":
        focus(items[i - 1]);
        break;
      case "ArrowDown":
        focus(items[i + 1]);
        break;
      case "Home":
        focus(items[0]);
        break;
      case "End":
        focus(items.at(-1));
        break;
      case "ArrowRight":
        if (current.getAttribute("aria-expanded") === "false") current.click();
        else if (fileParent(items[i + 1]?.dataset.path || "") === path)
          focus(items[i + 1]);
        break;
      case "ArrowLeft":
        if (current.getAttribute("aria-expanded") === "true" && !filter.value)
          current.click();
        else focus(items.find((el) => el.dataset.path === fileParent(path)));
        break;
      default:
        return;
    }
    event.preventDefault();
  };
  $("collapseFolders").onclick = () => {
    expanded.clear();
    browse("");
  };

  function show(path, file, refresh = false, locate = false) {
    folder = path;
    selected = file;
    reveal = locate && !!file;
    if (reveal) cursor = file;
    ++searchId;
    clearTimeout(searchTimer);
    filter.value = status.textContent = "";
    if (refresh) directories.clear();
    for (let p = path; p; p = fileParent(p)) expanded.add(p);
    draw();
  }
  return { show, resolveWiki, invalidate: (path) => directories.delete(path) };
}

function setupSidebar(pause) {
  const panel = $("fileBrowser"),
    toggle = $("toggleFileTree"),
    divider = $("fileDivider");
  const narrow = matchMedia("(max-width: 720px)");
  let collapsed = false,
    mobileTree = true;
  function layout() {
    const visible = narrow.matches ? mobileTree : !collapsed;
    $("fileSidebar").hidden = !visible;
    $("fileWorkspace").hidden = narrow.matches && visible;
    if ($("fileWorkspace").hidden) pause();
    divider.hidden = narrow.matches || !visible;
    toggle.setAttribute("aria-expanded", visible);
  }
  function showTree() {
    collapsed = false;
    mobileTree = true;
    layout();
  }
  function showFile() {
    mobileTree = false;
    layout();
  }
  toggle.onclick = () => {
    if ($("fileSidebar").hidden) {
      showTree();
      $("fileFilter").focus();
    } else {
      collapsed = true;
      layout();
    }
  };
  $("returnPreview").onclick = () => {
    showFile();
    toggle.focus();
  };
  narrow.addEventListener("change", layout);
  const width = workspaceSetting("width", () => preferred);
  let preferred = width >= 252 && width <= 520 ? width : 290;
  function resize(width) {
    const max = Math.min(520, Math.max(290, Math.floor(innerWidth * 0.48)));
    if (width != null)
      preferred = Math.round(Math.min(max, Math.max(252, width)));
    const value = Math.min(max, preferred);
    panel.style.setProperty("--tree-width", value + "px");
    divider.setAttribute("aria-valuemin", "252");
    divider.setAttribute("aria-valuemax", max);
    divider.setAttribute("aria-valuenow", value);
  }
  divider.onpointerdown = (event) => {
    if (event.button === 0) divider.setPointerCapture(event.pointerId);
  };
  divider.onpointermove = (event) => {
    if (divider.hasPointerCapture(event.pointerId)) resize(event.clientX);
  };
  divider.onkeydown = (event) => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    resize(
      $("fileSidebar").offsetWidth + (event.key === "ArrowLeft" ? -20 : 20),
    );
  };
  divider.ondblclick = () => resize(290);
  window.addEventListener("resize", () => resize());
  resize();
  layout();
  return { showTree, showFile };
}
