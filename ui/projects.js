"use strict";

// Shared by the Files workspace and the standalone Markdown reader.
function projectElement(parent, tag, text, cls) {
  const el = document.createElement(tag);
  if (text != null) el.textContent = text;
  if (cls) el.className = cls;
  parent.append(el);
  return el;
}

function projectButton(parent, text, click, cls) {
  const button = projectElement(parent, "button", text, cls);
  button.type = "button";
  button.onclick = click;
  return button;
}

function projectDialog(title, type) {
  const dialog = projectElement(
    document.body,
    "dialog",
    null,
    "projectDialog " + type,
  );
  dialog.setAttribute("aria-label", title);
  const head = projectElement(dialog, "div", null, "projectHead");
  projectElement(head, "h2", title);
  const close = projectButton(head, "×", () => dialog.close());
  close.setAttribute("aria-label", "Close");
  const body = projectElement(dialog, "div", null, "projectBody");
  const status = projectElement(dialog, "div", "", "projectStatus");
  status.setAttribute("role", "status");
  function error(e) {
    status.classList.add("failed");
    status.textContent = e.message;
  }
  dialog.onclose = () => dialog.remove();
  dialog.showModal();
  return { dialog, body, status, error };
}

// Traverse only the files exposed by the library. Avoid indexing on startup,
// limit concurrency and stop issuing requests as soon as the dialog closes.
async function scanProject(dialog, status, visit, mode = "contents") {
  const queue = [{ path: "", folder: true }];
  let skipped = 0,
    count = 0;
  for (let i = 0; i < queue.length && dialog.open;) {
    const batch = queue.slice(i, i + 6);
    await Promise.all(
      batch.map(async ({ path, folder }) => {
        try {
          const data = await requestFile(folder ? "list" : "open", path);
          if (!dialog.open) return;
          if (folder) {
            for (const entry of data.entries) {
              if (!entry.folder && mode !== "contents") {
                if (mode === "names")
                  visit((path ? path + "/" : "") + entry.name, "");
                continue;
              }
              queue.push({
                path: (path ? path + "/" : "") + entry.name,
                folder: entry.folder,
              });
            }
            if (mode === "folders") visit(path);
          } else {
            visit(path, data.source);
            count++;
          }
        } catch (e) {
          if (!path) throw e;
          skipped++;
        }
      }),
    );
    i += batch.length;
    status.textContent =
      mode !== "contents" ? "Finding folders…" : "Reading files… " + count;
  }
  return skipped ? " · " + skipped + " skipped" : "";
}

async function projectSearch(open, exclude = "") {
  const pick = !!exclude;
  const { dialog, body, status, error } = projectDialog(
    pick ? "Open beside current file" : "Global search",
    "searchDialog",
  );
  const input = projectElement(body, "input");
  input.type = "search";
  input.placeholder = pick
    ? "Filter by filename"
    : "Search files, nodes and walkthrough steps";
  input.setAttribute("aria-label", input.placeholder);
  input.focus();
  const results = projectElement(body, "div", null, "projectResults");
  const files = new Map();
  let pending = true,
    note = "",
    timer;
  function draw() {
    results.replaceChildren();
    const term = input.value.trim();
    const query = term.toLowerCase();
    let count = 0;
    function match(path, line, number, index) {
      if (++count > 200) return;
      const button = projectButton(results, "", () => {
        dialog.close();
        const hit = { term, number, occurrence: 0, scenario: -1, step: -1 };
        if (number) {
          for (const line of files.get(path).split(/\r?\n/).slice(0, number)) {
            if (line.toLowerCase().includes(query)) hit.occurrence++;
            if (/^\s*(?:%%\s*)?walkthrough\s/.test(line)) {
              hit.scenario++;
              hit.step = -1;
            }
            if (hit.scenario >= 0 && /^\s*(?:%%\s*)?step\s/.test(line))
              hit.step++;
          }
        }
        open(path, number ? hit : null);
      });
      projectElement(button, "strong", path + (number ? " · " + number : ""));
      if (number) {
        const snippet = projectElement(button, "span");
        const start = Math.max(0, index - 54);
        snippet.append((start ? "…" : "") + line.slice(start, index));
        projectElement(
          snippet,
          "mark",
          line.slice(index, index + query.length),
        );
        snippet.append(
          line.slice(index + query.length, index + query.length + 110),
        );
      }
    }
    for (const [path, text] of files) {
      if (path.toLowerCase().includes(query)) match(path);
      if (query && !pick) {
        let number = 0;
        for (const line of text.split(/\r?\n/)) {
          number++;
          const index = line.toLowerCase().indexOf(query);
          if (index !== -1) match(path, line, number, index);
          if (count > 200) break;
        }
      }
      if (count > 200) break;
    }
    status.textContent =
      (count > 200
        ? "First 200 results · refine your search"
        : count
          ? count + (count === 1 ? " result" : " results")
          : pending
            ? "Searching…"
            : "No matches") + note;
  }
  input.oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(draw, 100);
  };
  dialog.onkeydown = (e) => {
    if (e.key === "Enter" && e.target === input) {
      draw();
      results.firstChild?.click();
    }
    if (
      (e.key === "ArrowDown" || e.key === "ArrowUp") &&
      (e.target === input || results.contains(e.target))
    ) {
      e.preventDefault();
      if (e.key === "ArrowDown")
        (e.target === input
          ? results.firstChild
          : e.target.nextSibling
        )?.focus();
      else (e.target.previousSibling || input).focus();
    }
  };
  try {
    note = await scanProject(
      dialog,
      status,
      (path, text) => {
        if (path !== exclude) files.set(path, text);
      },
      pick ? "names" : "contents",
    );
    pending = false;
    draw();
  } catch (e) {
    error(e);
  }
}

function searchShortcut(open) {
  document.addEventListener(
    "keydown",
    (e) => {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.shiftKey &&
        e.key.toLowerCase() === "f"
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!document.querySelector("dialog[open]")) projectSearch(open);
      }
    },
    true,
  );
}

function updateNoteTabs(path, destination, version, nextVersion) {
  try {
    const key = projectKey("kermode.markdown.tabs.v1");
    const files = JSON.parse(localStorage.getItem(key) || "[]");
    const old = projectKey("kermode.markdown.draft:" + path);
    const draft = JSON.parse(localStorage.getItem(old));
    if (draft && destination) {
      const next = projectKey("kermode.markdown.draft:" + destination);
      if (localStorage.getItem(next)) return;
      if (draft.version === version) draft.version = nextVersion;
      localStorage.setItem(next, JSON.stringify(draft));
      localStorage.removeItem(old);
    }
    if (files.includes(path) && (destination || !draft))
      localStorage.setItem(
        key,
        JSON.stringify([
          ...new Set(
            files.map((f) => (f === path ? destination : f)).filter(Boolean),
          ),
        ]),
      );
  } catch {
    toast("Couldn't update saved editor tabs.");
  }
}

function setupProjects(open, change, split) {
  const rows = $("fileEntries");
  const scope = projectScope.split("/");
  const roots = requestFile("workspaces", "")
    .then((data) => data.roots)
    .catch(() => []);
  roots.then((list) => {
    const name = list.find((r) => r.id === scope[0])?.name || "Workspace";
    $("projectName").textContent = scope.length > 1 ? scope.at(-1) : name;
    $("changeProject").title =
      "Switch workspace · " + [name, ...scope.slice(1)].join("/");
  });
  $("changeProject").onclick = async () => {
    const { dialog, body, status, error } = projectDialog(
      "Switch workspace",
      "workspaceDialog",
    );
    const list = await roots;
    const options = projectElement(body, "div", null, "projectResults");
    function add(id, label) {
      const b = projectButton(options, label, async () => {
        try {
          await requestFile("list", "", { workspace: id });
          location.assign(projectUrl("/files", id));
        } catch (e) {
          error(e);
        }
      });
      if (id === projectScope) b.setAttribute("aria-current", "true");
    }
    for (const root of list) add(root.id, root.name || "Project");
    const base = scope[0];
    try {
      const dirs = await requestFile("list", "", { workspace: base });
      const folders = new Set(
        dirs.entries.filter((e) => e.folder).map((e) => e.name),
      );
      const selected = $("breadcrumbs").lastElementChild?.dataset.folder;
      if (scope.length > 1) folders.add(scope.slice(1).join("/"));
      if (selected) folders.add([...scope.slice(1), selected].join("/"));
      if (folders.size) projectElement(options, "small", "Project folders");
      for (const folder of [...folders].sort())
        add(base + "/" + folder, folder);
      status.textContent =
        "Select a project or use a folder as its own workspace. Add other roots with KERMODE_WORKSPACES.";
    } catch (e) {
      error(e);
    }
  };
  const search = (path, hit) => open(path, "", { hit });
  searchShortcut(search);
  $("globalSearch").onclick = () => projectSearch(search);
  $("knowledgeGraph").onclick = () => projectGraph(open);

  function actions(path) {
    const { dialog, body } = projectDialog(fileName(path), "actionDialog");
    for (const action of [
      "Open in split view",
      "Rename",
      "Move",
      "Duplicate",
      "Delete",
    ]) {
      projectButton(
        body,
        action,
        () => {
          dialog.close();
          if (action === "Open in split view") split(path);
          else manage(path, action);
        },
        action === "Delete" ? "danger" : "",
      );
    }
  }

  async function manage(path, action, folder) {
    const { dialog, body, status, error } = projectDialog(
      action + " file",
      "manageDialog",
    );
    projectElement(body, "p", path, "sourcePath");
    const form = projectElement(body, "form");
    let field;
    const name = fileName(path);
    const parent = fileParent(path);
    if (action === "Delete") {
      projectElement(
        form,
        "p",
        "Permanently delete this saved file? Links to it will stop working.",
      );
    } else if (action === "Move") {
      field = projectElement(form, "select");
      field.setAttribute("aria-label", "Destination folder");
      const add = (dir) =>
        field.add(
          new Option(dir || "Files (root)", dir, false, dir === folder),
        );
      if (folder !== undefined) add(folder);
      else
        scanProject(
          dialog,
          status,
          (dir) => {
            if (dir !== parent) add(dir);
          },
          "folders",
        )
          .then((note) => {
            status.textContent = field.length
              ? note
              : "Create another folder first.";
          })
          .catch(error);
    } else {
      field = projectElement(form, "input");
      field.setAttribute("aria-label", "Filename");
      field.required = true;
      field.value =
        action === "Rename" ? name : name.replace(/(\.[^.]+)$/, " copy$1");
      field.focus();
      field.setSelectionRange(0, field.value.lastIndexOf("."));
    }
    const controls = projectElement(form, "div", null, "projectFoot");
    projectButton(controls, "Cancel", () => dialog.close());
    const submit = projectElement(
      controls,
      "button",
      action,
      action === "Delete" ? "removeFile" : "primary",
    );
    submit.disabled = true;
    try {
      const { version } = await requestFile("open", path);
      submit.disabled = false;
      form.onsubmit = async (e) => {
        e.preventDefault();
        let destination = "";
        if (field) {
          const dir = action === "Move" ? field.value : parent;
          const next = action === "Move" ? name : field.value.trim();
          if (
            !next ||
            /[\\/]/.test(next) ||
            isNote(next) !== isNote(name) ||
            isDiagram(next) !== isDiagram(name)
          )
            return error(
              Error("Enter a filename with the same document type."),
            );
          if (action === "Move" && field.selectedIndex < 0) return;
          destination = (dir ? dir + "/" : "") + next;
          if (destination === path)
            return error(Error("Choose a different name or folder."));
        }
        submit.disabled = true;
        try {
          await change(
            action === "Rename" ? "move" : action.toLowerCase(),
            path,
            destination,
            version,
          );
          dialog.close();
        } catch (e) {
          error(e);
          submit.disabled = false;
        }
      };
    } catch (e) {
      error(e);
    }
  }
  rows.addEventListener(
    "click",
    (e) => {
      if (!e.target.closest(".fileMore")) return;
      e.stopPropagation();
      actions(e.target.closest("[data-path]").dataset.path);
    },
    true,
  );
  rows.oncontextmenu = (e) => {
    const item = e.target.closest("[draggable=true]");
    if (!item) return;
    e.preventDefault();
    actions(item.dataset.path);
  };
  rows.addEventListener("keydown", (e) => {
    const item = e.target.closest("[draggable=true]");
    if (!item) return;
    if (
      ["F2", "Delete", "ContextMenu"].includes(e.key) ||
      (e.shiftKey && e.key === "F10")
    ) {
      e.preventDefault();
      if (e.key === "F2" || e.key === "Delete")
        manage(item.dataset.path, e.key === "F2" ? "Rename" : "Delete");
      else actions(item.dataset.path);
    }
  });
  let dragging, hover;
  function clearDrop() {
    hover?.classList.remove("dropTarget");
    hover = null;
  }
  rows.ondragstart = (e) => {
    dragging = e.target.closest("[draggable=true]")?.dataset.path;
    if (!dragging) return;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", dragging);
  };
  rows.ondragend = () => {
    dragging = null;
    clearDrop();
  };
  const sidebar = $("fileSidebar");
  sidebar.ondragover = (e) => {
    if (!dragging) return;
    const target = e.target.closest("[data-folder]");
    clearDrop();
    if (!target || target.dataset.folder === fileParent(dragging)) return;
    e.preventDefault();
    hover = target;
    hover.classList.add("dropTarget");
    e.dataTransfer.dropEffect = "move";
  };
  sidebar.ondragleave = (e) => {
    if (!sidebar.contains(e.relatedTarget)) clearDrop();
  };
  sidebar.ondrop = (e) => {
    if (!hover || !dragging) return;
    e.preventDefault();
    manage(dragging, "Move", hover.dataset.folder);
    dragging = null;
    clearDrop();
  };
}

function setupContents() {
  const toggle = $("toggleContents"),
    list = $("contentsList");
  let expanded = false,
    article;
  function show() {
    toggle.hidden = !article;
    list.hidden = !expanded || !article;
    toggle.setAttribute("aria-expanded", !list.hidden);
  }
  toggle.onclick = () => {
    expanded = !expanded;
    show();
  };
  return (content) => {
    article = content;
    list.replaceChildren();
    show();
    if (!article) return;
    const head = projectElement(list, "div", null, "projectHead");
    projectElement(head, "strong", "Contents");
    projectButton(head, "×", toggle.onclick).setAttribute(
      "aria-label",
      "Close contents",
    );
    const headings = [...article.querySelectorAll("h1,h2,h3,h4,h5,h6")];
    if (!headings.length)
      projectElement(list, "p", "No headings in this note.");
    const min = headings.reduce((n, h) => Math.min(n, Number(h.tagName[1])), 6);
    for (const h of headings) {
      const button = projectButton(list, h.textContent, () => {
        if (matchMedia("(max-width: 900px)").matches) toggle.click();
        for (
          let parent = h.parentElement;
          parent;
          parent = parent.parentElement
        )
          if (parent.tagName === "DETAILS") parent.open = true;
        h.scrollIntoView({ block: "start" });
        list.querySelector("[aria-current]")?.removeAttribute("aria-current");
        button.setAttribute("aria-current", "location");
      });
      button.style.setProperty("--level", Number(h.tagName[1]) - min);
    }
  };
}

// Extract references without mounting previews, fetching images or running players.
function projectReferences(file, text) {
  const refs = [];
  function add(href, wiki = false) {
    if (!href || href.startsWith("#")) return;
    const target = bindFileLink(document.createElement("a"), file, href, null);
    if (target && target !== file) refs.push({ target, wiki });
  }
  function diagram(source) {
    for (const m of source.matchAll(
      /^\s*click\s+\S+\s+(?:href\s+)?"([^"\n]+)"/gm,
    ))
      add(m[1]);
  }
  if (isDiagram(file)) diagram(text);
  else {
    const fragment = GFM.DOMPurify.sanitize(GFM.parse(text), {
      RETURN_DOM_FRAGMENT: true,
      ALLOWED_TAGS: [
        "a",
        "img",
        "pre",
        "code",
        "math",
        "p",
        "li",
        "div",
        "span",
      ],
      ALLOWED_ATTR: ["href", "src", "class"],
    });
    const wiki = new WeakSet();
    linkNotes(fragment, wiki);
    for (const a of fragment.querySelectorAll("a[href]"))
      add(a.getAttribute("href"), wiki.has(a));
    for (const img of fragment.querySelectorAll("img[src]"))
      add(img.getAttribute("src"));
    for (const code of fragment.querySelectorAll("pre > code"))
      if (/\blanguage-(kermode|kmd|mermaid|mmd)\b/i.test(code.className))
        diagram(code.textContent);
  }
  return refs;
}

async function projectGraph(open) {
  const { dialog, body, status, error } = projectDialog(
    "Knowledge graph",
    "graphDialog",
  );
  const refs = new Map();
  try {
    await loadMarkdown();
    const note = await scanProject(dialog, status, (file, text) =>
      refs.set(file, projectReferences(file, text)),
    );
    if (!dialog.open) return;
    const paths = [...refs.keys()].sort();
    const edges = [],
      neighbors = new Map(paths.map((p) => [p, new Set()]));
    const byName = new Map();
    const key = (p) =>
      fileName(p)
        .toLowerCase()
        .replace(/\.markdown$/, ".md");
    for (const path of paths) {
      if (!byName.has(key(path))) byName.set(key(path), []);
      byName.get(key(path)).push(path);
    }
    for (const [path, links] of refs) {
      const seen = new Set();
      for (let { target, wiki } of links) {
        if (wiki && !refs.has(target)) {
          const matches = byName.get(key(target)) || [];
          const local = matches.filter(
            (p) => fileParent(p) === fileParent(target),
          );
          if (local.length === 1) target = local[0];
          else if (matches.length === 1) target = matches[0];
        }
        if (!refs.has(target) || seen.has(target) || path === target) continue;
        seen.add(target);
        edges.push([path, target]);
        neighbors.get(path).add(target);
        neighbors.get(target).add(path);
      }
    }
    const tools = projectElement(body, "div", null, "graphTools");
    const filter = projectElement(tools, "input");
    filter.type = "search";
    filter.placeholder = "Find a file and its connections";
    filter.setAttribute("aria-label", "Filter graph");
    const view = projectElement(body, "div", null, "graphViewport");
    const surface = projectElement(view, "div", null, "graphSurface");
    let zoom = 1;
    const scale = (factor) => {
      zoom = Math.min(2, Math.max(0.35, factor));
      surface.style.zoom = zoom;
    };
    projectButton(tools, "−", () => scale(zoom / 1.25)).title = "Zoom out";
    projectButton(tools, "+", () => scale(zoom * 1.25)).title = "Zoom in";
    projectButton(tools, "Fit", () =>
      scale(
        Math.min(
          1,
          view.clientWidth / surface.offsetWidth,
          view.clientHeight / surface.offsetHeight,
        ),
      ),
    );
    const legend = projectElement(body, "div", null, "graphLegend");
    projectElement(legend, "span", "Markdown");
    projectElement(legend, "span", "Diagram");
    projectElement(legend, "small", "Select a file to open it");
    function draw() {
      const query = filter.value.trim().toLowerCase();
      const hits = paths.filter((p) => p.toLowerCase().includes(query));
      const visible = new Set(hits);
      for (const p of hits)
        for (const near of neighbors.get(p)) visible.add(near);
      const order = [...visible].sort(
        (a, b) => neighbors.get(b).size - neighbors.get(a).size,
      );
      const coords = new Map();
      const columns = Math.max(
        2,
        Math.min(6, Math.ceil(Math.sqrt(order.length))),
      );
      let y = 0,
        cols = 0;
      // Place connected files together in breadth-first order. Isolates share
      // the last rows. Each card has a fixed slot, including very long names.
      let col = 0;
      for (const start of order) {
        if (coords.has(start)) continue;
        const queue = [start];
        for (let i = 0; i < queue.length; i++) {
          const p = queue[i];
          if (coords.has(p)) continue;
          coords.set(p, { x: col * 228 + 26, y: y + 26 });
          cols = Math.max(cols, col + 1);
          if (++col === columns) {
            col = 0;
            y += 100;
          }
          for (const n of neighbors.get(p))
            if (visible.has(n) && !coords.has(n)) queue.push(n);
        }
      }
      surface.replaceChildren();
      surface.style.width = Math.max(240, cols * 228 + 10) + "px";
      surface.style.height = Math.max(110, y + (col ? 100 : 0) + 12) + "px";
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.innerHTML =
        '<defs><marker id="edgeHead" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto"><path fill="#8473bf" d="M0 0L7 3.5L0 7Z"/></marker></defs>';
      surface.append(svg);
      const lines = [];
      for (const [a, b] of edges) {
        const u = coords.get(a),
          v = coords.get(b);
        if (!u || !v) continue;
        const line = document.createElementNS(svg.namespaceURI, "path");
        const dir = Math.sign(v.x - u.x);
        let route;
        if (u.y === v.y && Math.abs(u.x - v.x) === 228) {
          route = `M${u.x + (dir > 0 ? 184 : 0)} ${u.y + 26}h${dir * 44}`;
        } else if (u.y === v.y) {
          // Run long links through the gutter above the row.
          route = `M${u.x + 92} ${u.y}v-18H${v.x + 92}v18`;
        } else {
          const down = Math.sign(v.y - u.y);
          const x1 = u.x + 92,
            x2 = v.x + 92;
          const y1 = u.y + (down > 0 ? 52 : 0),
            y2 = v.y + (down > 0 ? 0 : 52);
          if (Math.abs(v.y - u.y) === 100)
            route = `M${x1} ${y1} C${x1} ${y1 + down * 28} ${x2} ${y2 - down * 28} ${x2} ${y2}`;
          else
            route = `M${x1} ${y1}v${down * 18}H${v.x - 16}V${y2 - down * 18}H${x2}V${y2}`;
        }
        line.setAttribute("d", route);
        line.setAttribute("marker-end", "url(#edgeHead)");
        svg.append(line);
        lines.push({ line, a, b });
      }
      function highlight(path) {
        for (const { line, a, b } of lines)
          line.style.opacity = !path || a === path || b === path ? 1 : 0.12;
        for (const [p, c] of coords)
          c.node.classList.toggle(
            "muted",
            !!path && p !== path && !neighbors.get(path).has(p),
          );
      }
      for (const [p, c] of coords) {
        const node = projectButton(
          surface,
          "",
          () => {
            dialog.close();
            open(p);
          },
          "graphNode",
        );
        c.node = node;
        node.title = p;
        node.setAttribute("aria-label", p);
        node.style.left = c.x + "px";
        node.style.top = c.y + "px";
        node.classList.toggle("note", isNote(p));
        node.innerHTML = "<i>" + icon(fileIcon(p)) + "</i>";
        const text = projectElement(node, "span");
        projectElement(text, "strong", fileName(p));
        projectElement(text, "small", fileParent(p) || "Files");
        node.onmouseenter = node.onfocus = () => highlight(p);
        node.onmouseleave = node.onblur = () => highlight(null);
      }
      status.textContent =
        coords.size +
        " of " +
        paths.length +
        " files · " +
        lines.length +
        " links" +
        note;
      if (!coords.size)
        projectElement(
          surface,
          "p",
          query ? "No matching files." : "No documents or diagrams yet.",
        );
    }
    filter.oninput = draw;
    draw();
    filter.focus();
  } catch (e) {
    error(e);
  }
}
