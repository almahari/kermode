"use strict";

function setupStudio() {
  const button = (parent, label, click, title = label) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.title = title;
    b.onclick = click;
    parent.append(b);
    return b;
  };
  const dialog = $("toolDialog"),
    body = $("toolBody"),
    tabs = $("docTabs");
  const finder = $("finder"),
    completion = $("completion"),
    help = $("wordHelp");
  const map = $("hitMap");
  const storeKey = projectKey("kermode.tabs.v1");
  let docs = [{}],
    index = 0,
    tabKey,
    diagnostic,
    current,
    hidden,
    pick = 0;
  const snapshot = () => ({
    name: $("name").value,
    source: source.value,
    theme,
  });
  function restore(fallback) {
    try {
      const saved = JSON.parse(localStorage.getItem(storeKey));
      if (
        saved?.docs?.[saved.index] &&
        saved.docs.every(
          (d) => typeof d.name === "string" && typeof d.source === "string",
        )
      ) {
        docs = saved.docs;
        for (const d of docs) if (d.file) d.file.saved ??= d.source;
        index = saved.index;
        return docs[index];
      }
    } catch {}
    return fallback;
  }
  function save() {
    Object.assign(docs[index], snapshot());
    library.status(docs[index]);
    const key = JSON.stringify([
      index,
      ...docs.map((d) => [
        d.name,
        d.file?.path,
        d.file && d.file.saved !== d.source,
      ]),
    ]);
    if (key !== tabKey) {
      tabKey = key;
      tabs.replaceChildren();
      docs.forEach((doc, i) => {
        const item = document.createElement("div");
        item.className = i === index ? "selected" : "";
        tabs.append(item);
        const name = doc.name || "Untitled";
        const title = doc.file?.path || name;
        if (doc.file && doc.file.saved !== doc.source)
          item.classList.add("unsaved");
        button(item, name, () => switchDoc(i), title).setAttribute(
          "aria-pressed",
          i === index,
        );
        if (docs.length > 1)
          button(item, "×", () => closeDoc(i), "Close " + name);
        if (i === index) tabs.scrollLeft = item.offsetLeft - tabs.offsetLeft;
      });
    }
    localStorage.setItem(
      storeKey,
      JSON.stringify({
        index,
        docs: docs.map(({ source, name, theme, file }) => ({
          source,
          name,
          theme,
          file: file && {
            ...file,
            saved: file.saved === source ? undefined : file.saved,
          },
        })),
      }),
    );
  }
  function switchDoc(i, closing = false) {
    if (!closing && index === i) return;
    if (!closing)
      Object.assign(docs[index], snapshot(), {
        historyStack,
        step,
        caret: source.selectionStart,
        scroll: source.scrollTop,
      });
    index = i;
    const d = docs[i];
    historyStack = d.historyStack || [];
    step = d.step ?? -1;
    lastEdit = 0;
    theme = Object.hasOwn(colors, d.theme) ? d.theme : "bloom";
    if (step < 0) loadSource(d.name, d.source, true);
    else {
      wantedStep = wantedScenario = 0;
      auto = true;
      tab(false);
      source.value = d.source;
      $("name").value = d.name;
      source.setSelectionRange(d.caret, d.caret);
      update();
      source.scrollTop = d.scroll;
    }
  }
  function open(name, text) {
    docs.push({ name, source: text, theme });
    switchDoc(docs.length - 1);
  }
  function openFile(path, data) {
    const i = docs.findIndex((d) => !d.file?.local && d.file?.path === path);
    const existing = docs[i];
    const text = data.source.replace(/\r\n?/g, "\n");
    if (existing && existing.file.version === data.version) {
      switchDoc(i);
      tab(false);
      return true;
    }
    if (
      existing &&
      existing.source !== existing.file.saved &&
      !confirm(
        "This file changed on the server. Discard your unsaved edits and reload " +
          path +
          "? Cancel to keep your draft.",
      )
    )
      return false;
    const next = {
      name: path
        .split("/")
        .pop()
        .replace(/\.[^.]+$/, ""),
      source: text,
      theme: existing?.theme || theme,
      file: { path, version: data.version, saved: text },
    };
    if (i < 0) docs.push(next);
    else docs[i] = next;
    switchDoc(i < 0 ? docs.length - 1 : i, i === index);
    return true;
  }
  function closeDoc(i) {
    if (
      !confirm(
        'Close "' +
          (docs[i].name || "Untitled") +
          (docs[i].file && docs[i].source !== docs[i].file.saved
            ? '" and discard unsaved changes?'
            : '"? This removes its local draft.'),
      )
    )
      return;
    docs.splice(i, 1);
    if (i === index) switchDoc(Math.min(i, docs.length - 1), true);
    else {
      if (i < index) index--;
      save();
    }
  }
  $("newDoc").onclick = () =>
    open("Untitled", "kermode flow\nlayout right\n\nStart -> Finish");
  function tool(title) {
    $("toolTitle").textContent = title;
    body.replaceChildren();
    if (!dialog.open) dialog.showModal();
  }
  $("dismissTool").onclick = () => dialog.close();
  function jump(start, end = start) {
    dialog.close();
    tab(false);
    source.focus();
    source.setSelectionRange(start, end);
    const css = getComputedStyle(source);
    const line = source.value.slice(0, start).split("\n").length - 1;
    source.scrollTop = Math.max(
      0,
      line * parseFloat(css.lineHeight) - source.clientHeight / 3,
    );
    source.scrollLeft = Math.max(
      0,
      (start - source.value.lastIndexOf("\n", start - 1)) * charWidth() -
        source.clientWidth / 2,
    );
    sync();
  }
  function goLine(i) {
    const start = source.value
      .split("\n")
      .slice(0, i)
      .reduce((n, l) => n + l.length + 1, 0);
    const end = source.value.indexOf("\n", start);
    jump(start, end < 0 ? source.value.length : end);
  }
  function replace(start, end, text) {
    source.setRangeText(text, start, end, "end");
    record();
    jump(start + text.length);
  }
  const word = /[A-Za-z0-9_-]/;
  function token(at) {
    let start = at,
      end = at;
    while (start && word.test(source.value[start - 1])) start--;
    while (end < source.value.length && word.test(source.value[end])) end++;
    if (source.value[end] === ">")
      while (end > start && source.value[end - 1] === "-") end--;
    return { start, end, text: source.value.slice(start, end) };
  }
  // Keep literal strings, snippets and comments out of structural editing.
  function lines() {
    let fence = "",
      inTour = false;
    return source.value.split("\n").map((line, i) => {
      const raw = line.trim().replace(/^%%\s*/, "");
      if (/^walkthrough\s+"/.test(raw)) inTour = true;
      const marker = raw.match(/^`{3,}/)?.[0];
      const code = !!fence || !!marker;
      if (fence && raw === fence) fence = "";
      else if (!fence && marker) fence = marker;
      return { i, line, raw, inTour, code };
    });
  }
  function declaredNames(scene) {
    const names = new Set(Object.keys(scene?.nodes || {}));
    for (const g of scene?.groups || []) {
      names.add(g.id);
      for (const member of g.members) names.add(member);
    }
    return names;
  }
  function references() {
    const native = isNative(),
      refs = [],
      edges = [];
    const names = declaredNames(current?.scene);
    let offset = 0;
    for (const { line, code, inTour, i } of lines()) {
      if (!code) {
        const mask = (s) => " ".repeat(s.length);
        let clean = line.replace(/"(?:\\.|[^"\\])*"/g, mask);
        if (inTour) clean = clean.replace(/^\s*%%/, mask);
        else if (!native)
          clean = clean
            .replace(/^\s*%%\s*(?=@place )/, mask)
            .replace(/\[[^\]]*]|\([^)]*\)|\{[^}]*}|\|[^|]*\|/g, mask);
        clean = clean.replace(/\/\/.*|%%.*/, "");
        const tokens = [
          ...clean.matchAll(
            /<--?>|-->|==>|-\.->|->|=>|[A-Za-z_](?:[A-Za-z0-9_]|-(?![-.=>]))*/g,
          ),
        ];
        function add(t, definition = false) {
          if (
            !t ||
            t[0].endsWith(">") ||
            refs.at(-1)?.start === offset + t.index
          )
            return;
          const end = t.index + t[0].length;
          if (!native && !inTour && /^[\[({]/.test(line.slice(end)))
            definition = true;
          refs.push({
            name: t[0],
            line: i,
            start: offset + t.index,
            end: offset + end,
            definition,
          });
        }
        const first = tokens[0]?.[0];
        let connected = false;
        tokens.forEach((t, k) => {
          if (!t[0].endsWith(">")) return;
          connected = true;
          if (!inTour) edges.push(i);
          if (!native || k === 1 || inTour) add(tokens[k - 1]);
          add(tokens[k + 1]);
        });
        if (!connected && first) {
          if (inTour) {
            if (["pulse", "show", "hide", "highlight", "zoom"].includes(first))
              add(tokens[1]);
          } else if (
            [
              "style",
              "place",
              "click",
              "actor",
              "participant",
              "hide",
              "collapse",
            ].includes(first)
          )
            add(tokens[1]);
          else if (
            native &&
            ![
              "kermode",
              "layout",
              "component",
              "links",
              "radius",
              "gap",
              "curve",
            ].includes(first)
          )
            add(tokens[1], true);
          else if (!native && names.has(first)) add(tokens[0], true);
        }
      }
      offset += line.length + 1;
    }
    return { refs, edges, names };
  }
  function locate(name) {
    const matches = references().refs.filter((r) => r.name === name);
    const found = matches.find((r) => r.definition) || matches[0];
    if (found) jump(found.start, found.end);
    else toast("Select a node ID first");
  }
  function rename() {
    const { refs, names } = references();
    if (!names.size || !refs.length)
      return toast("Render a valid flowchart first");
    tool("Rename a node");
    const form = document.createElement("form"),
      from = document.createElement("select"),
      to = document.createElement("input");
    from.setAttribute("aria-label", "Current node");
    names.forEach((id) => from.add(new Option(id, id)));
    const id = token(source.selectionStart).text;
    if (names.has(id)) from.value = id;
    to.required = true;
    to.placeholder = "New node ID";
    to.pattern = "[A-Za-z_][A-Za-z0-9_\\-]*";
    const submit = document.createElement("button");
    submit.className = "primary";
    submit.textContent = "Rename references";
    form.append(from, to, submit);
    body.append(form);
    to.focus();
    to.oninput = from.onchange = () => to.setCustomValidity("");
    form.onsubmit = async (e) => {
      e.preventDefault();
      const old = from.value,
        name = to.value;
      let updated = source.value;
      const matches = refs.filter((r) => r.name === old);
      try {
        if (names.has(name)) throw Error("That ID already exists.");
        if (!matches.length) throw Error("No supported references found.");
        for (const r of matches.reverse())
          updated = updated.slice(0, r.start) + name + updated.slice(r.end);
        const data = await (await request(undefined, updated)).json();
        const renamed = declaredNames(data.scene);
        if (
          !renamed.has(name) ||
          renamed.has(old) ||
          renamed.size !== names.size
        )
          throw Error(
            "Could not rename all references safely. Use Find to inspect them.",
          );
        if (!dialog.open) return;
        source.value = updated;
        record();
        jump(matches.at(-1).start, matches.at(-1).start + name.length);
      } catch (err) {
        to.setCustomValidity(err.message);
        to.reportValidity();
      }
    };
  }

  function find() {
    finder.hidden = false;
    if (source.selectionEnd > source.selectionStart)
      $("query").value = source.value.slice(
        source.selectionStart,
        source.selectionEnd,
      );
    $("query").focus();
    $("query").select();
    mark();
  }
  function mark() {
    const q = finder.hidden ? "" : $("query").value.toLowerCase();
    for (const item of map.querySelectorAll("rect"))
      item.classList.toggle("match", !!q && item.dataset.label.includes(q));
    $("player")
      .querySelectorAll("g[data-id]")
      .forEach((el) =>
        el.classList.toggle(
          "foundNode",
          !!q &&
            (el.dataset.id + " " + el.textContent).toLowerCase().includes(q),
        ),
      );
  }
  $("findTool").onclick = find;
  $("query").oninput = mark;
  $("endFind").onclick = () => {
    finder.hidden = true;
    mark();
    source.focus();
  };
  finder.onsubmit = (e) => {
    e.preventDefault();
    const q = $("query").value;
    if (!q) return;
    let pos = source.value.indexOf(q, source.selectionEnd);
    if (pos < 0) pos = source.value.indexOf(q);
    if (pos < 0) return toast("No matches");
    jump(pos, pos + q.length);
    $("query").focus();
  };
  $("replaceNext").onclick = () => {
    const q = $("query").value;
    if (
      q &&
      source.value.slice(source.selectionStart, source.selectionEnd) === q
    )
      replace(
        source.selectionStart,
        source.selectionEnd,
        $("replacement").value,
      );
    finder.requestSubmit();
  };
  $("replaceAll").onclick = () => {
    const q = $("query").value;
    if (!q || !source.value.includes(q)) return;
    replace(
      0,
      source.value.length,
      source.value.split(q).join($("replacement").value),
    );
  };

  function format() {
    let level = 0;
    const native = isNative(),
      flowchart = /^\s*(flowchart|graph)\b/.test(source.value);
    const result = lines()
      .map(({ i, line, raw, inTour, code }) => {
        if (code || !raw) return line;
        if (!inTour && !native && !flowchart) return line;
        const text = raw.replace(/"(?:\\.|[^"\\])*"/g, '""').split("//")[0];
        if (inTour) {
          const start = Math.max(0, level - (text.startsWith("}") ? 1 : 0));
          level = Math.max(
            0,
            level +
              (text.match(/\{/g) || []).length -
              (text.match(/\}/g) || []).length,
          );
          return (native ? "" : "%% ") + "  ".repeat(start) + raw;
        }
        if (native) {
          if (text.trim() === "}") level = Math.max(0, level - 1);
          const indent = "  ".repeat(level);
          if (/^(group|layer)\s.*\{\s*$/.test(text)) level++;
          return (
            indent +
            line
              .trim()
              .split(/("(?:\\.|[^"\\])*"|\/\/.*)/)
              .map((chunk, k) =>
                k % 2
                  ? chunk
                  : chunk.replace(/\s*(<--?>|-\.->|==>|->|=>)\s*/g, " $1 "),
              )
              .join("")
              .trimEnd()
          );
        }
        if (/^end\b/.test(raw)) level = Math.max(0, level - 1);
        const out = "  ".repeat(i === 0 ? 0 : 1 + level) + line.trim();
        if (/^subgraph\b/.test(raw)) level++;
        return out;
      })
      .join("\n");
    if (result !== source.value) {
      source.value = result;
      record();
    }
  }
  function outline() {
    const root = $("outline");
    root.replaceChildren();
    const stack = [root];
    $("folded").hidden = false;
    $("exitFold").onclick = () => {
      $("folded").hidden = true;
      source.focus();
    };
    $("foldAll").onclick = () =>
      root.querySelectorAll("details").forEach((d) => (d.open = false));
    $("unfoldAll").onclick = () =>
      root.querySelectorAll("details").forEach((d) => (d.open = true));
    let literal = false;
    for (const { line, raw, i, code } of lines()) {
      if (!raw) continue;
      const opening = code
        ? !literal
        : /^(?:group|layer|walkthrough|step|parallel|branch|repeat|background)\b.*\{\s*$|^(subgraph|loop|alt|opt|par)\s|^class\s+\w+\s*\{$/.test(
            raw,
          );
      if (opening) {
        const d = document.createElement("details"),
          summary = document.createElement("summary");
        const title = document.createElement("span");
        title.textContent = i + 1 + "  " + line.trim();
        summary.append(title);
        button(summary, "Edit", (e) => {
          e.preventDefault();
          goLine(i);
        });
        d.append(summary);
        stack.at(-1).append(d);
        d.open = stack.length === 1;
        stack.push(d);
        if (code) literal = true;
      }
      if (!opening)
        button(
          stack.at(-1),
          i +
            1 +
            "  " +
            (line.length > 200 ? line.slice(0, 200) + "…" : line.trim()),
          () => goLine(i),
        );
      if (
        (code && literal && !opening && /^`{3,}$/.test(raw)) ||
        (!code && /^(}|end)$/.test(raw))
      ) {
        if (stack.length > 1) stack.pop();
        literal = false;
      }
    }
  }
  const docsFor = {
    layout: "Set direction with right, left, up, down or grid N.",
    box: 'box ID "Label" creates a rectangular node.',
    pill: 'pill ID "Label" creates a start or end node.',
    diamond: "Declare a decision node with an ID and quoted label.",
    database: "Draw a data store.",
    document: "Use a wavy-bottom page for a form, file or report.",
    hexagon: "Mark a preparation or validation step.",
    subroutine: "Show a reusable process with double side bars.",
    circle: "Draw a circular node.",
    place: "place ID X Y sets a node’s center.",
    click: 'click ID "Guide.md" links a node to a project file in Files.',
    style: "style ID fill #RRGGBB stroke #RRGGBB text #RRGGBB",
    group:
      'group ID "Label" { opens a boundary around nodes. Close with } on its own line.',
    layer:
      'layer ID "Label" { starts a top-level band. Use layout right for columns.',
    collapse: "collapse ID folds a group or layer, keeping external arrows.",
    hide: "Hide a container or hide a target during a walkthrough.",
    component: "Define a reusable node shape and colors.",
    gap: "Space between nodes in SVG units.",
    links: "Set the default arrow color with a six-digit hex value.",
    curve: "Choose auto, straight, smooth, step or rounded.",
    walkthrough: "A named set of steps played on the diagram.",
    step: "A titled group of actions.",
    flow: "Move a dot along an existing connection.",
    parallel: "Play branches together. Use wait all or wait any.",
    pulse: "Pulse a node for a duration.",
    duration: "Set elapsed time, e.g. 2s or 500ms.",
    description: "Explain a step using a quoted sentence.",
    delay: "Wait for a duration.",
    wait: "Pause until the viewer continues.",
    flowchart: "Start a Mermaid flowchart. Use LR or TD for the direction.",
    linkStyle: "Style a Mermaid link by its zero-based number.",
    subgraph: "Group Mermaid nodes until end.",
    sequenceDiagram: "Describe ordered messages between participants.",
  };
  function snippets() {
    tool("Insert a snippet");
    const native = isNative();
    const templates = native
      ? {
          Decision:
            'diamond check "Ready?"\ncheck -> Yes "Allow"\ncheck => No "Deny"',
          Group:
            'group services "Services" {\n  box api "API"\n  box auth "Auth"\n}\napi -> auth',
          Layer: 'layer data "Storage" {\n  database db "Records"\n}',
          Component:
            'component service box fill #e3efff stroke #5797ef\nservice API "API service"',
          "Shapes and arrows":
            'document form "Order"\nhexagon check "Validate"\nsubroutine save "Save"\nform -.-> check ==> save <-> db',
          Database: 'database db "Records"\nAPI -> db "Read"',
        }
      : {
          Decision: "check{Ready?} -->|Yes| OK\ncheck -->|No| Retry",
          Group: "subgraph Services\n  API --> DB[(Data)]\nend",
          "Link style":
            "linkStyle 0 interpolate basis stroke:#7856ce,stroke-width:3px",
        };
    const [a, b] = current?.scene.edges[0] || ["A", "B"];
    templates.Walkthrough = (
      'walkthrough "Demo" {\n  step "Send" {\n    flow ' +
      a +
      " -> " +
      b +
      " duration 2s\n  }\n}"
    )
      .split("\n")
      .map((l) => (native ? "" : "%% ") + l)
      .join("\n");
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem("kermode.snippets")) || {};
    } catch {}
    const selected = source.value.slice(
      source.selectionStart,
      source.selectionEnd,
    );
    if (selected)
      button(body, "Save selection as a snippet", () => {
        const title = prompt("Snippet name");
        if (!title) return;
        try {
          localStorage.setItem(
            "kermode.snippets",
            JSON.stringify({ ...saved, [title]: selected }),
          );
          snippets();
        } catch {
          toast("Storage is full");
        }
      });
    for (const [name, text] of Object.entries({ ...templates, ...saved }))
      button(
        body,
        name,
        () => {
          const at = source.selectionStart;
          replace(
            at,
            source.selectionEnd,
            (at && source.value[at - 1] !== "\n" ? "\n" : "") + text + "\n",
          );
        },
        text,
      );
  }
  const actions = [
    ["Find & replace", find, "⌘ / Ctrl F"],
    ["Rename node", rename, "F2"],
    [
      "Go to definition",
      () => locate(token(source.selectionStart).text),
      "F12",
    ],
    ["Format code", format, "⇧ Alt F"],
    ["Fold & navigate", outline],
    ["Insert snippet", snippets],
    [
      "Suggestions",
      () => {
        source.focus();
        suggest(true);
      },
      "Ctrl Space",
    ],
  ];
  actions.forEach(([name, fn, key]) => {
    const b = button($("commands"), name, () => {
      menus();
      $("folded").hidden = true;
      fn();
    });
    if (key) {
      const k = document.createElement("small");
      k.textContent = key;
      b.append(k);
    }
  });
  function charWidth() {
    const ctx = document.createElement("canvas").getContext("2d");
    const css = getComputedStyle(source);
    ctx.font = css.fontSize + " " + css.fontFamily;
    return ctx.measureText("0").width;
  }
  function showAt(popup, x, y) {
    popup.hidden = false;
    popup.style.left =
      Math.max(4, Math.min(x, innerWidth - popup.offsetWidth - 6)) + "px";
    popup.style.top =
      Math.max(
        4,
        y + popup.offsetHeight > innerHeight ? y - popup.offsetHeight - 26 : y,
      ) + "px";
  }
  function suggest(explicit) {
    const { start } = token(source.selectionStart);
    const part = source.value.slice(start, source.selectionStart);
    if (!explicit && part.length < 2) return;
    const prefix = source.value.slice(0, start),
      line = prefix.split("\n").at(-1);
    if (
      !explicit &&
      (line.match(/"/g)?.length % 2 || line.trimStart().startsWith("//"))
    )
      return;
    const inTour = /^\s*(?:%%\s*)?walkthrough\s+"/m.test(prefix);
    const list = inTour
      ? "walkthrough step description flow pulse duration wait parallel branch delay color show hide highlight zoom background repeat"
      : isNative()
        ? "layout down up left right grid group layer collapse hide box node pill database diamond circle document hexagon subroutine style place click component gap links fill stroke text walkthrough actor title " +
          (nativeExamples?.["Mixed arrows"]
            ? "curve rounded smooth straight step radius head pattern width color"
            : "")
        : "flowchart graph LR TD TB RL subgraph end style click classDef linkStyle interpolate sequenceDiagram participant stateDiagram-v2 erDiagram classDiagram";
    const items = [
      ...new Set([
        ...list.trim().split(/\s+/),
        ...Object.keys(latest?.scene.nodes || {}),
      ]),
    ]
      .filter(
        (w) => w !== part && w.toLowerCase().startsWith(part.toLowerCase()),
      )
      .slice(0, 7);
    if (!items.length) return;
    pick = 0;
    completion.replaceChildren();
    items.forEach((w) => {
      const b = button(
        completion,
        w,
        () => replace(start, source.selectionStart, w),
        docsFor[w] || w,
      );
      b.onmousedown = (e) => e.preventDefault();
    });
    completion.firstChild.className = "picked";
    const rect = source.getBoundingClientRect(),
      css = getComputedStyle(source);
    showAt(
      completion,
      rect.left + (line.length + part.length) * charWidth() - source.scrollLeft,
      rect.top +
        parseFloat(css.paddingTop) +
        prefix.split("\n").length * parseFloat(css.lineHeight) -
        source.scrollTop,
    );
  }
  source.addEventListener("input", (e) => {
    if (e.inputType === "insertText" && !e.isComposing) suggest(false);
  });
  source.addEventListener(
    "keydown",
    (e) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key))
        completion.hidden = true;
      if (
        !completion.hidden &&
        ["Tab", "Enter", "ArrowUp", "ArrowDown", "Escape"].includes(e.key)
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === "Escape") completion.hidden = true;
        else if (["Enter", "Tab"].includes(e.key))
          completion.children[pick].click();
        else {
          const items = completion.children;
          items[pick].className = "";
          pick =
            (pick + (e.key === "ArrowUp" ? -1 : 1) + items.length) %
            items.length;
          items[pick].className = "picked";
        }
        return;
      }
      if (
        e.key === "F2" ||
        e.key === "F12" ||
        (e.ctrlKey && e.code === "Space") ||
        (e.altKey && e.shiftKey && e.code === "KeyF")
      ) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === "F2") rename();
        else if (e.key === "F12") locate(token(source.selectionStart).text);
        else if (e.code === "Space") suggest(true);
        else format();
      }
    },
    true,
  );
  document.addEventListener("keydown", (e) => {
    if (
      !hidden &&
      !$("editorPage").hidden &&
      !document.querySelector("dialog[open]") &&
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "f"
    ) {
      e.preventDefault();
      find();
    }
    if (e.key === "Escape" && !finder.hidden) $("endFind").click();
  });
  document.addEventListener("pointerdown", (e) => {
    if (!completion.contains(e.target)) completion.hidden = true;
  });
  source.onmousemove = (e) => {
    const r = source.getBoundingClientRect(),
      css = getComputedStyle(source);
    const row = Math.floor(
      (e.clientY - r.top + source.scrollTop - parseFloat(css.paddingTop)) /
        parseFloat(css.lineHeight),
    );
    const col = Math.floor(
      (e.clientX - r.left + source.scrollLeft) / charWidth(),
    );
    const line = source.value.split("\n")[row];
    const term =
      line && col >= 0 && col < line.length
        ? (line.slice(0, col).match(/\w+$/)?.[0] || "") +
          (line.slice(col).match(/^\w+/)?.[0] || "")
        : "";
    const doc = Object.hasOwn(docsFor, term) ? docsFor[term] : null;
    help.hidden = true;
    if (doc) {
      help.textContent = doc;
      showAt(help, e.clientX + 10, e.clientY + 20);
    }
  };
  source.onmouseleave = () => (help.hidden = true);
  function mode(value) {
    $("folded").hidden = true;
    hidden = value;
    $("docBar").hidden = value;
    if (value) {
      finder.hidden = true;
      mark();
      completion.hidden = help.hidden = true;
    }
    $("diagnostic").hidden = value || !diagnostic;
  }
  function changed() {
    $("folded").hidden = true;
    current = diagnostic = null;
    map.replaceChildren();
    $("diagnostic").hidden =
      $("issueLine").hidden =
      help.hidden =
      completion.hidden =
        true;
  }
  function align(css) {
    if (!diagnostic) return;
    $("issueLine").style.top =
      parseFloat(css.paddingTop) +
      diagnostic.line * parseFloat(css.lineHeight) -
      source.scrollTop +
      "px";
    $("issueLine").style.height = css.lineHeight;
  }
  function error(message) {
    const line = +(message.match(/\bline\s+(\d+)/i)?.[1] || 0) - 1;
    const note = $("diagnostic");
    note.textContent = message;
    note.title = message;
    note.hidden = hidden;
    note.onclick = () => (line >= 0 ? goLine(line) : source.focus());
    if (line >= 0) {
      diagnostic = { line };
      $("issueLine").hidden = false;
      align(getComputedStyle(source));
    }
  }
  function rendered(svg) {
    current = latest;
    const { edges, refs } = references();
    map.setAttribute("viewBox", svg.getAttribute("viewBox"));
    function target(tag, attrs, fn) {
      const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const [key, value] of Object.entries(attrs))
        el.setAttribute(key, value);
      el.onclick = fn;
      map.append(el);
      return el;
    }
    const paths = new Map();
    latest.scene.edges.forEach(([a, b, d], i) => {
      if (!d) return;
      const line = latest.arrows?.[i]?.line - 1;
      const at = Number.isInteger(line) ? line : edges[i];
      if (at == null) return;
      const jumpTo = () => goLine(at);
      paths.set(d, jumpTo);
      target("path", { d, "aria-label": a + " to " + b }, jumpTo);
    });
    const labels = new Map(nodes.map((n) => [n.dataset.id, n.textContent]));
    for (const [name, [x, y, w, h]] of Object.entries(latest.scene.nodes)) {
      const frame = latest.scene.groups?.find((g) => g.id === name);
      const rect = target(
        "rect",
        {
          x: x - w / 2,
          y: y - h / 2,
          width: w,
          height: frame && !frame.collapsed ? 36 : h,
          rx: 8,
          "aria-label": name,
        },
        () => locate(name),
      );
      rect.dataset.label = (
        name +
        " " +
        (labels.get(name) || "")
      ).toLowerCase();
      rect.dataset.node = name;
      if (frame) {
        const toggle = target(
          "rect",
          {
            x: x - w / 2 + 4,
            y: y - h / 2 + (frame.collapsed ? h / 2 - 13 : 6),
            width: 24,
            height: 26,
            rx: 6,
            class: "foldFrame",
            "aria-label":
              (frame.collapsed ? "Expand " : "Collapse ") + frame.label,
          },
          () => placement.toggle(name, "collapse"),
        );
        map.prepend(rect, toggle);
      }
    }
    const stage = $("player").querySelector(".stage");
    if (stage)
      stage.onclick = (e) => {
        const g = e.target.closest("g[data-id]");
        if (g?.dataset.kind && e.target.localName === "path")
          placement.toggle(g.dataset.id, "collapse");
        else if (g && Object.hasOwn(latest.scene.nodes, g.dataset.id))
          locate(g.dataset.id);
        else paths.get(e.target.getAttribute("d"))?.();
      };
    placement.mount(map, stage, refs, labels);
    mark();
  }
  return {
    mode,
    restore,
    open,
    save,
    align,
    changed,
    error,
    rendered,
    active: () => docs[index],
    openFile,
    relocate(path, destination, version, nextVersion) {
      for (const doc of docs) {
        if (doc.file?.local || doc.file?.path !== path) continue;
        if (!destination) delete doc.file;
        else {
          doc.file.path = destination;
          if (doc.file.version === version) doc.file.version = nextVersion;
          doc.name = fileName(destination).replace(/\.[^.]+$/, "");
          if (doc === docs[index]) $("name").value = doc.name;
        }
        window.save();
      }
    },
  };
}
