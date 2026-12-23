"use strict";

// Positions are SVG node centers in both languages. Keep drag previews separate
// from the draft, history, walkthrough player and export state until release.
function setupPlacement() {
  const snap = $("snapGrid"),
    modal = $("labelDialog"),
    input = $("nodeLabel");
  let drag,
    pending,
    editing,
    references = [],
    labels,
    enabled = false;
  const gridSize = 20;
  try {
    snap.setAttribute(
      "aria-pressed",
      localStorage.getItem("kermode.snap") === "true",
    );
  } catch {}
  snap.onclick = () => {
    const value = snap.getAttribute("aria-pressed") !== "true";
    snap.setAttribute("aria-pressed", value);
    try {
      localStorage.setItem("kermode.snap", value);
    } catch {}
  };
  function head() {
    const all = source.value.split("\n");
    return all.slice(
      0,
      latest.tours.length ? latest.tours[0].first - 1 : all.length,
    );
  }
  function directive(line, native) {
    return line.match(
      native
        ? /^(\s*place\s+)(\S+)(\s+)[^\s/]+(\s+)[^\s/]+(\s*(?:\/\/.*)?)$/
        : /^(\s*%% @place +)(\S+)(\s+)\S+(\s+)\S+(\s*)$/,
    );
  }
  function append(lines, text) {
    let i = lines.length;
    while (i && !lines[i - 1].trim()) i--;
    lines.splice(i, 0, text);
    return lines;
  }
  function frame(id) {
    return latest.scene.groups?.find((g) => g.id === id);
  }
  function toggle(id, action) {
    if (!enabled || !frame(id)) return;
    const lines = [];
    let removed = false;
    for (const line of head()) {
      const m = line.match(/^(\s*)(hide|collapse)\s+([\w-]+)\s*(\/\/.*)?$/);
      if (m?.[2] === action && m[3] === id) {
        removed = true;
        if (m[4]) lines.push(m[1] + m[4]);
      } else lines.push(line);
    }
    if (!removed) append(lines, action + " " + id);
    auto = true;
    commit(complete(lines));
  }
  function controls() {
    const menu = $("containerMenu");
    const groups = latest.scene.groups || [];
    $("containerTools").hidden = !enabled || !groups.length;
    if ($("containerTools").hidden) menu.hidden = true;
    menu.replaceChildren();
    const heading = document.createElement("strong");
    heading.textContent = "Groups and layers";
    menu.append(heading);
    for (const g of groups) {
      const row = document.createElement("div");
      row.style.paddingLeft = Math.min(g.depth, 6) * 12 + "px";
      const name = document.createElement("span");
      name.textContent = g.label;
      name.title = g.kind + " " + g.id;
      if (g.hidden) name.className = "muted";
      function action(key, title, glyph) {
        const btn = document.createElement("button");
        btn.title = title + " " + g.label;
        btn.setAttribute("aria-label", btn.title);
        btn.innerHTML = "<i>" + icon(glyph) + "</i>";
        btn.onclick = () => toggle(g.id, key);
        return btn;
      }
      const fold = action(
        "collapse",
        g.collapsed ? "Expand" : "Collapse",
        "down",
      );
      if (g.collapsed) fold.className = "closed";
      row.append(
        fold,
        name,
        action("hide", g.hidden ? "Show" : "Hide", g.hidden ? "eyeOff" : "eye"),
      );
      menu.append(row);
    }
  }
  function write(lines, id, point) {
    const native = isNative();
    // The displayed center can differ from the automatic anchor after
    // a child was pinned. Move the anchor and every explicit pin together.
    const group = point && native && frame(id);
    const translate = (coords) =>
      coords.map(
        (v, i) =>
          Math.round((v + Number(point[i]) - latest.scene.nodes[id][i]) * 100) /
          100,
      );
    const destination = group ? translate(group.anchor) : point;
    let found = false;
    const updated = [];
    for (const line of lines) {
      const m = directive(line, native);
      if (group && m && group.members.includes(m[2])) {
        const [x, y] = translate(
          line
            .trim()
            .split(/\s+/)
            .slice(2, 4)
            .map((v) => parseFloat(v)),
        );
        updated.push(m[1] + m[2] + m[3] + x + m[4] + y + m[5]);
        continue;
      }
      if (!m || m[2] !== id) {
        updated.push(line);
        continue;
      }
      if (point && !found) {
        updated.push(
          m[1] + id + m[3] + destination[0] + m[4] + destination[1] + m[5],
        );
        found = true;
      } else if (m[5].trim()) updated.push(line.match(/^\s*/)[0] + m[5].trim());
    }
    if (point && !found)
      append(
        updated,
        (native ? "place " : "    %% @place ") +
          id +
          " " +
          destination.join(" "),
      );
    return updated;
  }
  function complete(lines) {
    return lines
      .concat(
        latest.tours.length
          ? source.value.split("\n").slice(latest.tours[0].first - 1)
          : [],
      )
      .join("\n");
  }
  function commit(text) {
    if (text === source.value) return;
    const { selectionStart, selectionEnd, scrollTop, scrollLeft } = source;
    source.value = text;
    source.setSelectionRange(selectionStart, selectionEnd);
    source.scrollTop = scrollTop;
    source.scrollLeft = scrollLeft;
    record();
  }
  function resetState() {
    const id = $("node").value;
    const native = isNative();
    const pinned =
      enabled && head().some((l) => directive(l, native)?.[2] === id);
    $("resetPosition").disabled = !pinned;
    $("unpin").hidden = !pinned;
    $("unpin").title = "Reset position of " + id;
  }
  $("node").addEventListener("change", resetState);
  $("resetPosition").onclick = $("unpin").onclick = () => {
    if (!enabled) return;
    auto = true;
    commit(complete(write(head(), $("node").value, null)));
  };
  function labelSource(id, value) {
    const quoted = JSON.stringify(value);
    const lines = head();
    if (isNative()) {
      for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(
          /^(\s*([\w-]+)\s+)([\w-]+)(\s*"(?:\\.|[^"\\])*")?/,
        );
        if (
          !m ||
          m[3] !== id ||
          [
            "style",
            "hide",
            "collapse",
            "place",
            "component",
            "layout",
            "links",
            "gap",
            "kermode",
          ].includes(m[2])
        )
          continue;
        if (
          (m[2] === "curve" || m[2] === "radius") &&
          !lines.some((l) => l.trim().startsWith("component " + m[2] + " "))
        )
          continue;
        lines[i] = m[1] + id + " " + quoted + lines[i].slice(m[0].length);
        return complete(lines);
      }
      return complete(append(lines, "box " + id + " " + quoted));
    }
    // Preserve the surrounding Mermaid delimiters and inline connections.
    const defs = references.filter(
      (r) => r.name === id && r.definition && r.line < lines.length,
    );
    let updated = source.value,
      matched = false;
    for (const ref of defs.reverse()) {
      const rest = updated.slice(ref.end);
      const shape = rest.match(/^(\(\[|\[|\{|\()/)?.[0];
      if (!shape) continue;
      const close = { "([": "])", "[": "]", "{": "}", "(": ")" }[shape];
      const old = rest.slice(shape.length);
      const literal = old.match(/^\s*"(?:\\.|[^"\\])*"\s*/);
      const end = old.indexOf(close, literal?.[0].length || 0);
      if (end < 0 || old.slice(0, end).includes("\n"))
        throw Error("Edit this label in Code.");
      updated = updated.slice(0, ref.end) + shape + quoted + old.slice(end);
      matched = true;
    }
    return matched
      ? updated
      : complete(append(lines, "    " + id + "[" + quoted + "]"));
  }
  function edit(id) {
    player?.pause();
    editing = { id, version };
    $("labelName").textContent = "Label for " + id;
    $("labelError").textContent = "";
    input.value = labels.get(id) || id;
    modal.showModal();
    input.select();
  }
  $("cancelLabel").onclick = () => modal.close();
  $("labelForm").onsubmit = async (e) => {
    e.preventDefault();
    const target = editing;
    const { id } = target;
    try {
      const value = input.value.trim();
      if (!value) throw Error("Enter a label.");
      if (value === labels.get(id)) return modal.close();
      if (!isNative() && value.includes('"'))
        throw Error("Use single quotes inside a Mermaid label.");
      const text = labelSource(id, value);
      const data = await (await request(undefined, text)).json();
      if (!modal.open || target !== editing || target.version !== version)
        return;
      const old = latest.scene;
      if (
        !data.placeable ||
        !Object.hasOwn(data.scene.nodes, id) ||
        Object.keys(old.nodes).length !==
          Object.keys(data.scene.nodes).length ||
        old.edges.length !== data.scene.edges.length ||
        old.edges.some(
          ([a, b], i) =>
            a !== data.scene.edges[i][0] || b !== data.scene.edges[i][1],
        )
      )
        throw Error("This label would change the flowchart. Edit it in Code.");
      modal.close();
      commit(text);
    } catch (error) {
      $("labelError").textContent = error.message;
    }
  };
  function nodeAt(e) {
    if (!enabled) return null;
    const item = e.target.closest("[data-node],g[data-id]");
    const id = item?.dataset.node ?? item?.dataset.id;
    return id && Object.hasOwn(latest.scene.nodes, id) ? { item, id } : null;
  }
  function mount(map, stage, refs, names) {
    enabled = latest.placeable && latest.kind === "flowchart";
    references = refs;
    labels = names;
    snap.hidden = !enabled;
    controls();
    resetState();
    for (const root of [map, stage].filter(Boolean)) {
      root.classList.toggle("movable", enabled);
      root.onpointerdown = enabled ? start : null;
      root.ondblclick = enabled
        ? (e) => {
            const node = nodeAt(e);
            if (node) edit(node.id);
          }
        : null;
    }
  }
  function start(e) {
    if (drag || pending || !e.isPrimary || e.button !== 0) return;
    const node = nodeAt(e);
    if (!node) return;
    const { item, id } = node;
    if (item.dataset.kind && e.target.localName === "path") return;
    const viewport = item.ownerSVGElement;
    const matrix = viewport.getScreenCTM();
    if (!matrix || !matrix.a) return;
    player?.pause();
    const [x, y] = latest.scene.nodes[id];
    drag = {
      id,
      item,
      viewport,
      x,
      y,
      left: e.clientX,
      top: e.clientY,
      scale: matrix.a,
      pointer: e.pointerId,
      moving: new Set([id, ...(frame(id)?.members || [])]),
      lines: head(),
    };
    item.setPointerCapture(e.pointerId);
    item.onpointermove = move;
    item.onpointerup = drop;
    item.onlostpointercapture = item.onpointercancel = cancel;
  }
  function shift(d) {
    const [x, y] = d.positions[d.id];
    for (const el of d.shapes) {
      const [cx, cy] = d.positions[el.dataset.id];
      el.setAttribute(
        "transform",
        "translate(" +
          [cx + d.point[0] - x, cy + d.point[1] - y].join(" ") +
          ")",
      );
    }
  }
  function show(d, svg, scene) {
    const copy = passiveSvg(svg);
    copy.classList.add("dragCopy");
    copy.setAttribute("viewBox", d.viewport.getAttribute("viewBox"));
    if (d.viewport === $("hitMap"))
      copy.style.cssText = d.viewport.style.cssText;
    if (d.copy) d.copy.replaceWith(copy);
    else d.viewport.before(copy);
    d.copy = copy;
    d.positions = scene.nodes;
    d.shapes = [...copy.querySelectorAll("g[data-id]")].filter(
      (el) =>
        d.moving.has(el.dataset.id) &&
        Object.hasOwn(d.positions, el.dataset.id),
    );
    shift(d);
  }
  // At most one render in flight. Reuse the exact backend routing and styles,
  // and move the shape immediately while waiting for the next set of paths.
  async function reroute(d) {
    if (d.rendering || drag !== d) return;
    d.rendering = true;
    const point = d.point;
    try {
      const code = write(d.lines, d.id, point).join("\n");
      const data = await (await request(undefined, code)).json();
      if (drag === d) show(d, data.svg, data.scene);
    } catch (error) {
      if (drag === d) d.note.textContent = error.message;
    } finally {
      d.rendering = false;
      if (drag === d && point !== d.point)
        requestAnimationFrame(() => reroute(d));
    }
  }
  function align(d, axis, value, locked, free) {
    let best = 5 / d.scale,
      match;
    if (!free)
      for (const [name, p] of Object.entries(latest.scene.nodes)) {
        const delta = Math.abs(p[axis] - value);
        if (
          delta < best &&
          !d.moving.has(name) &&
          !frame(name)?.members.includes(d.id)
        ) {
          match = p[axis];
          best = delta;
        }
      }
    let next = value;
    if (!locked) {
      if (match !== undefined) next = match;
      else if (!free && snap.getAttribute("aria-pressed") === "true")
        next = Math.round(value / gridSize) * gridSize;
      next = Math.round(next * 100) / 100;
    }
    next = Math.max(-100000, Math.min(100000, next));
    const guide = d.guides[axis];
    guide.hidden = match === undefined || Math.abs(match - next) > 0.01;
    const m = d.viewport.getScreenCTM();
    const parent = d.viewport.parentElement.getBoundingClientRect();
    guide.style[axis ? "top" : "left"] =
      (axis ? m.f - parent.top : m.e - parent.left) + next * d.scale + "px";
    return next;
  }
  function move(e) {
    const d = drag;
    if (!d || e.pointerId !== d.pointer) return;
    const x = e.clientX - d.left,
      y = e.clientY - d.top;
    if (!d.copy && Math.hypot(x, y) < 4) return;
    if (!d.copy) {
      const host = d.viewport.parentElement;
      host.classList.add("moving");
      d.guides = ["vertical", "horizontal"].map((direction) => {
        const line = document.createElement("div");
        line.className = "dragGuide " + direction;
        host.append(line);
        return line;
      });
      d.note = document.createElement("div");
      d.note.className = "dragNote";
      host.append(d.note);
    }
    const horizontal = Math.abs(x) >= Math.abs(y);
    const lockX = e.shiftKey && !horizontal,
      lockY = e.shiftKey && horizontal;
    const point = [
      align(d, 0, d.x + (lockX ? 0 : x / d.scale), lockX, e.altKey),
      align(d, 1, d.y + (lockY ? 0 : y / d.scale), lockY, e.altKey),
    ];
    if (d.point?.every((v, i) => v === point[i])) return;
    d.point = point;
    d.note.textContent = d.id + "  ·  " + point.join(", ");
    if (!d.copy) show(d, latest.svg, latest.scene);
    else shift(d);
    reroute(d);
  }
  function detach(d) {
    drag = null;
    d.item.onpointermove =
      d.item.onpointerup =
      d.item.onpointercancel =
      d.item.onlostpointercapture =
        null;
    if (d.item.hasPointerCapture(d.pointer))
      d.item.releasePointerCapture(d.pointer);
    d.note?.remove();
    d.guides?.forEach((g) => g.remove());
  }
  function clear(d) {
    d.copy?.remove();
    d.viewport.parentElement?.classList.remove("moving");
  }
  function cancel() {
    if (!drag) return;
    const d = drag;
    detach(d);
    clear(d);
  }
  function drop(e) {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    // Commit the point shown on screen even if a modifier was just released.
    detach(d);
    $("node").value = d.id;
    readNode();
    resetState();
    if (!d.copy) return;
    const text = complete(write(d.lines, d.id, d.point));
    if (text === source.value || (d.point[0] === d.x && d.point[1] === d.y))
      return clear(d);
    if (d.viewport === $("hitMap")) auto = false;
    pending = d;
    commit(text);
  }
  function finish() {
    if (pending) clear(pending);
    pending = null;
  }
  function changed() {
    cancel();
    enabled = false;
    $("resetPosition").disabled = true;
    $("unpin").hidden = true;
  }
  window.addEventListener("blur", cancel);
  document.addEventListener(
    "keydown",
    (e) => {
      if (drag && e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancel();
      }
    },
    true,
  );
  return {
    mount,
    toggle,
    changed,
    finish,
    write,
    get active() {
      return !!drag;
    },
    get dropping() {
      return !!pending;
    },
  };
}
