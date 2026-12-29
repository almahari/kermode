"use strict";
const $ = (id) => document.getElementById(id);
const refreshArrows = setupArrowSettings();
let player,
  latest,
  wantedScenario = 0,
  wantedStep = 0;
const icons = {
  split: "M3 4h18v16H3z M12 4v16",
  contents: "M3 6h1m4 0h13M3 12h1m4 0h10M3 18h1m4 0h13",
  graph: "M7 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0M23 9a3 3 0 1 1-6 0 3 3 0 0 1 6 0M14 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0M7 6l10 2M5 9l5 7M13 17l5-6",
  sidebar: "M3 4h18v16H3z M9 4v16",
  diagramPlus: "M3 3h6v6H3z M15 15h6v6h-6z M6 9v6q0 3 3 3h6 M14 6h7m-3.5-3.5v7",
  pagePlus: "M5 3h9l5 5v13H5z M14 3v6h5 M9 15h6m-3-3v6",
  foldAll: "M6 3l6 6 6-6M6 21l6-6 6 6",
  locate:
    "M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M12 2v5m0 10v5M2 12h5m10 0h5M12 12h.01",
  external: "M14 3h7v7 M21 3 10 14 M10 5H4v15h15v-6",
  diagram: "M3 3h6v6H3z M15 15h6v6h-6z M6 9v6q0 3 3 3h6",
  back: "M20 12H4m6-6-6 6 6 6",
  local: "M12 15V3m-5 5 5-5 5 5M4 14v6h16v-6",
  next: "M9 6l6 6-6 6",
  save: "M4 3h12l5 5v13H3V3z M7 3v6h9V3 M7 21v-8h10v8",
  refresh: "M20 10a8 8 0 1 0-1 7 M20 4v6h-6",
  folderPlus: "M3 19V5h7l2 3h9v11H3z M9 13h6m-3-3v6",
  page: "M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h4",
  layers: "M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5",
  eyeOff: "M3 3l18 18 M6 6Q3 8 2 12Q10 23 17 18 M10 4Q18 3 22 12L20 15",
  snap: "M4 5h.1M12 5h.1M20 5h.1M4 12h.1M12 12h.1M20 12h.1M4 19h.1M12 19h.1M20 19h.1",
  unpin: "M4 4l16 16M9 4h9l-2 6 3 3h-3M8 8l-3 5h8M12 13v8",
  import: "M12 3v12m-5-5 5 5 5-5M4 5v15h16V5",
  find: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
  help: "M22 12a10 10 0 11-20 0 10 10 0 1120 0M9 9a3 3 0 116 0c0 2-3 2-3 5m0 3h.01",
  play: "M5 3L20 12L5 21Z",
  edit: "M14 5l5 5M4 20l5-1L21 7a2 2 0 00-5-5L4 14z",
  folder: "M3 19V5a1 1 0 011-1h6l2 3h8a1 1 0 011 1v2M3 19l3-9h16l-3 10H4z",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  download: "M12 3v12m-5-5 5 5 5-5M3 15v4a2 2 0 002 2h14a2 2 0 002-2v-4",
  down: "M6 9l6 6 6-6",
  code: "M7 7l-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  sliders:
    "M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 105 0 2.5 2.5 0 10-5 0M13 17a2.5 2.5 0 105 0 2.5 2.5 0 10-5 0",
  undo: "M9 5l-6 6 6 6M3 11h11q7 0 7 8",
  redo: "M15 5l6 6-6 6m6-6H10q-7 0-7 8",
  copy: "M9 9h12v12H9z M15 6V3H3v12h3",
  eye: "M2 12Q12-5 22 12Q12 29 2 12Z M9 12a3 3 0 106 0 3 3 0 10-6 0",
  expand: "M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5",
  collapse: "M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  fit: "M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M8 8h8v8H8z",
  check: "M22 12a10 10 0 11-20 0 10 10 0 1120 0M7 12l3.5 3.5L17 9",
  close: "M5 5l14 14M19 5L5 19",
};
const icon = (name) =>
  '<svg viewBox="0 0 24 24" width="100%" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="' +
  icons[name] +
  '"/></svg>';
document
  .querySelectorAll("[data-icon]")
  .forEach((i) => (i.innerHTML = icon(i.dataset.icon)));
const colors = {
  bloom: "9068f5 54ccb1 f5bc5c",
  default: "6067d8 b0bafa e0e2ff",
  dark: "292a42 666ac1 b7b8ee",
  forest: "378352 99c982 dcecc2",
  neutral: "48484e 999aa1 d6d6d8",
  base: "ad815f deb791 fff2dc",
  neo: "5373a8 81c0ed c0eaff",
  "neo-dark": "142943 486899 9bbde9",
  classic: "8c60cc dcd4ff fff4b9",
  "classic-dark": "212333 7577aa c4bdec",
  redux: "5f6b7a aebaca e0e5ea",
  "redux-color": "3143cb fe7982 fcbd62",
  "redux-dark": "161821 43495d 8490ac",
  "redux-dark-color": "242132 8254ee fdac7e",
};
const source = $("source"),
  canvas = $("canvas"),
  drawing = $("drawing"),
  dialog = document.querySelector("dialog");
let examples,
  nativeExamples,
  showingNative,
  theme = "bloom",
  timer,
  version = 0,
  notice,
  width = 0,
  height = 0,
  scale = 1,
  dx = 0,
  dy = 0,
  auto = true;
let historyStack = [],
  step = -1,
  nodes = [],
  lastEdit = 0;
function toast(text) {
  clearTimeout(notice);
  $("toast").textContent = text;
  $("toast").hidden = false;
  notice = setTimeout(() => ($("toast").hidden = true), 2100);
}
function save() {
  try {
    studio.save();
    localStorage.setItem(
      projectKey("draft"),
      JSON.stringify({ source: source.value, theme, name: $("name").value }),
    );
  } catch {
    toast("Browser storage unavailable. Export your source to save it.");
  }
}
function record(group = false) {
  const now = Date.now();
  if (!group || now - lastEdit > 450) step++;
  historyStack[step] = {
    source: source.value,
    name: $("name").value,
    theme,
    caret: source.selectionStart,
  };
  historyStack.length = step + 1;
  if (step > 150) {
    historyStack.shift();
    step--;
  }
  lastEdit = group ? now : 0;
  update();
}
function travel(delta) {
  const entry = historyStack[step + delta];
  if (!entry) return;
  step += delta;
  lastEdit = 0;
  theme = entry.theme;
  $("name").value = entry.name;
  source.value = entry.source;
  source.setSelectionRange(entry.caret, entry.caret);
  update();
}
$("undo").onclick = () => travel(-1);
$("redo").onclick = () => travel(1);
$("name").oninput = save;
$("name").onchange = () => record();
$("name").onkeydown = (e) => {
  if (e.key === "Enter") e.target.blur();
};
// Same explicit header rule as native::matches. Also works during invalid edits.
function isNative() {
  const header = source.value
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line && !line.startsWith("//"));
  return header?.split(/\s+/)[0] === "kermode";
}
function update() {
  placement.changed();
  studio.changed();
  player?.pause();
  $("author").inert = true;
  const native = isNative();
  const language = native ? "Kermode" : "Mermaid";
  $("syntax").textContent = language;
  $("syntax").classList.toggle("native", native);
  $("sourceExport").dataset.ext = native ? "kmd" : "mmd";
  $("sourceExport").firstChild.textContent = language + " ";
  $("guide").textContent = native
    ? "Use the theme picker to change chart colors. Kermode flows also support per-node styles and placement."
    : "Use Mermaid configuration in the code for custom colors and layout.";

  save();
  paint();
  showTheme();
  $("undo").disabled = step === 0;
  $("redo").disabled = step === historyStack.length - 1;
  clearTimeout(timer);
  const id = ++version;
  $("status").textContent = "Rendering…";
  setValid(false);
  timer = setTimeout(() => preview(id), placement.dropping ? 0 : 140);
}
function setValid(ok) {
  $("arrowSettings").inert = !ok;
  document
    .querySelectorAll("#exports button:not(#sourceExport)")
    .forEach((b) => (b.disabled = !ok));
  $("apply").disabled = !ok;
  $("live").classList.toggle("stale", !ok);
  $("live").textContent = ok ? "Live" : "Paused";
  document.querySelector("footer i").style.color = ok ? "" : "#d89126";
}
function sync() {
  $("highlight").scrollTop = $("nums").scrollTop = source.scrollTop;
  $("highlight").scrollLeft = source.scrollLeft;
  const lines = source.value.slice(0, source.selectionStart).split("\n");
  $("cursor").textContent =
    "Ln " + lines.length + ", Col " + (lines.at(-1).length + 1);
  const css = getComputedStyle(source);
  studio.align(css);
  $("line").style.top =
    parseFloat(css.paddingTop) +
    (lines.length - 1) * parseFloat(css.lineHeight) -
    source.scrollTop +
    "px";
}
function paint() {
  const lines = source.value.split("\n");
  $("nums").textContent = lines.map((_, i) => i + 1).join("\n") + "\n ";
  const pattern = isNative()
    ? /\/\/.*$|"(?:\\.|[^"\\])*"|\b(?:walkthrough|step|parallel|branch|wait|duration|description|pulse|highlight|show|hide|zoom|background|repeat|delay|color|kermode|flow|sequence|pie|timeline|bar|line|title|layout|grid|up|down|left|right|component|group|layer|collapse|style|place|click|gap|links|curve|radius|pattern|head|width|rounded|straight|smooth|dotted|dashed|solid|fill|stroke|text|box|node|diamond|database|document|hexagon|subroutine|pill|circle|actor)\b|&lt;--?>|-\.->|==>|[-=]>|#[a-fA-F0-9]{6}|\b[A-Z]\b/g
    : /%%.*$|\b(?:flowchart|graph|sequenceDiagram|stateDiagram|classDiagram|erDiagram|gantt|mindmap|pie|journey|gitGraph|TD|TB|LR|RL|BT|classDef|linkStyle|interpolate|style|click|subgraph|end|participant|title|section|class|state|actor)\b|\|[^|]*\||[-.=]+>|\b[A-Z]\b|[()[\]{}]|"[^"]*"/g;
  $("highlight").innerHTML =
    lines
      .map((line) =>
        line
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replace(pattern, (token) => {
            const cls =
              token.startsWith("%%") || token.startsWith("//")
                ? "comment"
                : token.startsWith("|") ||
                    token.startsWith('"') ||
                    token.startsWith("#")
                  ? "tag"
                  : /^[A-Z]$/.test(token)
                    ? "id"
                    : /^\w/.test(token)
                      ? "kw"
                      : "sym";
            return '<span class="' + cls + '">' + token + "</span>";
          }),
      )
      .join("\n") + "\n ";
  sync();
}
source.oninput = () => record(true);
source.onscroll = source.onselect = source.onclick = source.onkeyup = sync;
source.onkeydown = (e) => {
  if ((e.ctrlKey || e.metaKey) && ["z", "y"].includes(e.key.toLowerCase())) {
    e.preventDefault();
    travel(e.shiftKey || e.key === "y" ? 1 : -1);
  } else if (e.key === "Tab" || e.key === "Enter") {
    e.preventDefault();
    const indent = source.value
      .slice(0, source.selectionStart)
      .split("\n")
      .at(-1)
      .match(/^ */)[0];
    source.setRangeText(
      e.key === "Tab" ? "    " : "\n" + indent,
      source.selectionStart,
      source.selectionEnd,
      "end",
    );
    record();
    const line = parseFloat($("line").style.top);
    if (line > source.clientHeight - 32) source.scrollTop += 32;
  }
};
async function request(format, text = source.value) {
  const step = format?.startsWith("step.") ? player?.step : undefined;
  if (step !== undefined) format = format.split(".")[1];
  const response = await fetch("/render", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      source: text,
      theme,
      format,
      step,
      scenario: player?.index,
    }),
  });
  if (!response.ok) throw Error(await response.text());
  return response;
}
function showDrawing(data) {
  const svg = new DOMParser().parseFromString(
    data.svg,
    "image/svg+xml",
  ).documentElement;
  const box = svg.getAttribute("viewBox").split(/[ ,]/).map(Number);
  // Keep SVG coordinates stationary when moving a node changes the viewBox.
  if (
    !auto &&
    latest &&
    !Object.keys(data.scene.nodes).some((id) =>
      Object.hasOwn(latest.scene.nodes, id),
    )
  )
    auto = true;
  if (!auto && latest) {
    const old = $("hitMap").viewBox.baseVal;
    dx += (box[0] + box[2] / 2 - old.x - old.width / 2) * scale;
    dy += (box[1] + box[3] / 2 - old.y - old.height / 2) * scale;
  }
  width = box[2];
  height = box[3];
  if (drawing.src) URL.revokeObjectURL(drawing.src);
  drawing.src = URL.createObjectURL(
    new Blob([data.svg], { type: "image/svg+xml" }),
  );
  drawing.hidden = false;
  canvas.style.backgroundColor = data.background || "";
  return svg;
}

function showAnimation(enabled) {
  const button = $("toggleAnimation");
  const hidden = !!studio.active().staticPreview;
  button.hidden = !enabled;
  button.title = hidden ? "Show animation" : "Hide animation";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-expanded", String(enabled && !hidden));
  button.querySelector("span").textContent = button.title;
  button.querySelector("i").innerHTML = icon(hidden ? "eye" : "eyeOff");
  if (hidden) player?.pause();
  const show = enabled && !hidden && !!player;
  $("player").hidden = !show;
  canvas.hidden = show;
  if (!player && enabled) $("error").hidden = hidden;
  if (!show) layout();
}
$("toggleAnimation").onclick = () => {
  const doc = studio.active();
  doc.staticPreview = !doc.staticPreview;
  showAnimation(true);
};

async function preview(id) {
  try {
    const data = await (await request()).json();
    if (id !== version) return;
    const svg = showDrawing(data);
    $("error").hidden = true;
    $("status").textContent = data.warnings.length
      ? data.warnings[0]
      : "Valid syntax";
    $("status").title = data.warnings.join("\n");
    setValid(true);
    refreshNodes(svg, data.kind, data.placeable);
    latest = data;
    refreshArrows(svg);
    $("author").inert = false;
    mountWalk(data);
    showAnimation(!!player);
    studio.rendered(svg);
    placement.finish();
  } catch (e) {
    if (id !== version) return;
    placement.finish();
    player?.pause();
    player = null;
    $("author").inert = true;
    $("tourExports").hidden = true;
    $("toggleAnimation").hidden = true;
    $("player").hidden = true;
    canvas.hidden = false;
    setValid(false);
    $("status").textContent = "Check diagram code";
    $("error").textContent = e.message;
    studio.error(e.message);
    $("error").hidden = false;
    $("custom").hidden = true;
    // Only offer a static fallback if the diagram itself renders. Keep
    // validation and exports tied to the original, unmodified source.
    const start = source.value.search(
      /^[ \t]*(?:%%[ \t]*)?walkthrough[ \t]+"/m,
    );
    if (start > 0) {
      try {
        const base = await (
          await request(undefined, source.value.slice(0, start))
        ).json();
        if (id !== version) return;
        showDrawing(base);
        showAnimation(true);
      } catch {
        // An invalid base diagram keeps its original diagnostic.
      }
    }
  }
}
function layout() {
  if (!width || !height || canvas.hidden || $("editorPage").hidden) return;
  const h = canvas.clientHeight,
    w = canvas.clientWidth;
  if (auto) {
    scale = Math.min(1.25, (w - 32) / width, (h - 91) / height);
    dx = dy = 0;
  }
  scale = Math.max(0.001, scale);
  Object.assign(drawing.style, {
    width: width * scale + "px",
    height: height * scale + "px",
    left: w / 2 + dx + "px",
    top: h / 2 - 25 + dy + "px",
  });
  $("hitMap").style.cssText = drawing.style.cssText;
  $("zoom").textContent = Math.round(scale * 100) + "%";
}
function zoom(value) {
  auto = false;
  scale = Math.min(8, Math.max(0.001, value));
  layout();
}
$("minus").onclick = () => zoom(scale / 1.2);
$("plus").onclick = () => zoom(scale * 1.2);
$("zoom").onclick = () => {
  dx = dy = 0;
  zoom(1);
};
$("fit").onclick = () => {
  auto = true;
  layout();
};
new ResizeObserver(layout).observe(canvas);
canvas.onwheel = (e) => {
  e.preventDefault();
  if (placement.active) return;
  zoom(scale * Math.exp(-e.deltaY * 0.0015));
};
canvas.onpointerdown = (e) => {
  if (e.target !== canvas) return;
  canvas.setPointerCapture(e.pointerId);
  auto = false;
  canvas.style.cursor = "grabbing";
  const x = e.clientX - dx,
    y = e.clientY - dy;
  canvas.onpointermove = (ev) => {
    dx = ev.clientX - x;
    dy = ev.clientY - y;
    layout();
  };
};
canvas.onlostpointercapture = () => {
  canvas.onpointermove = null;
  canvas.style.cursor = "";
};
$("split").onpointerdown = (e) => {
  e.target.setPointerCapture(e.pointerId);
  e.target.onpointermove = (ev) =>
    document.documentElement.style.setProperty(
      "--left",
      Math.min(70, Math.max(27, (ev.clientX / innerWidth) * 100)) + "%",
    );
};
$("split").onlostpointercapture = () => {
  $("split").onpointermove = null;
};
$("expand").onclick = () => {
  const full = document.querySelector("main").classList.toggle("full");
  $("expand").firstChild.innerHTML = icon(full ? "collapse" : "expand");
};
function tab(style, walk = false) {
  studio.mode(style || walk);
  $("walk").classList.toggle("active", walk);
  $("author").hidden = !walk;
  $("settings").hidden = !style;
  $("editor").hidden = style || walk;
  $("code").classList.toggle("active", !style && !walk);
  $("style").classList.toggle("active", style);
  if (!style) sync();
}
$("walk").onclick = () => tab(false, true);
$("code").onclick = () => tab(false);
$("style").onclick = () => tab(true);
function swatch(key) {
  return (
    '<span class="swatch">' +
    colors[key]
      .split(" ")
      .map((c) => '<b style="background:#' + c + '"></b>')
      .join("") +
    "</span>" +
    key
      .split("-")
      .map((s) => s[0].toUpperCase() + s.slice(1))
      .join(" ")
  );
}
for (const key of Object.keys(colors)) {
  for (const box of ["themes", "presets"]) {
    const b = document.createElement("button");
    b.innerHTML = swatch(key);
    b.dataset.key = key;
    b.onclick = () => {
      theme = key;
      record();
      menus();
    };
    $(box).append(b);
  }
}
function showTheme() {
  $("theme").innerHTML =
    swatch(theme) + '<i data-icon="down">' + icon("down") + "</i>";
  document
    .querySelectorAll("[data-key]")
    .forEach((b) => b.classList.toggle("chosen", b.dataset.key === theme));
}
function refreshNodes(svg, kind, placeable) {
  $("position").hidden = !placeable;
  const last = $("node").value;
  nodes =
    kind === "flowchart"
      ? [...svg.querySelectorAll("g[data-id]")].filter(
          (g) => !g.classList.length || g.classList.contains("node"),
        )
      : [];
  $("custom").hidden = !nodes.length;
  $("guide").hidden = !!nodes.length;
  $("node").replaceChildren(
    ...nodes.map(
      (g) => new Option(g.dataset.id + " · " + g.textContent, g.dataset.id),
    ),
  );
  if (nodes.some((g) => g.dataset.id === last)) $("node").value = last;
  if (nodes.length) readNode();
}
function readNode() {
  const g = nodes[$("node").selectedIndex],
    shape = g.firstElementChild;
  const xy = g.getAttribute("transform")?.match(/translate\(([^,]+),([^)]+)\)/);
  if (xy) {
    $("x").value = +xy[1];
    $("y").value = +xy[2];
  }
  const c = [
    shape.getAttribute("fill") || g.getAttribute("fill"),
    shape.getAttribute("stroke") || g.getAttribute("stroke"),
    g.querySelector("text")?.getAttribute("fill") ||
      g.parentElement.getAttribute("fill"),
  ];
  ["fill", "stroke", "ink"].forEach((key, i) => {
    $(key).value = /^#[0-9a-f]{6}$/i.test(c[i]) ? c[i] : "#222222";
  });
  for (const k of ["x", "y", "fill", "stroke", "ink"])
    $(k).dataset.old = $(k).value;
}
$("node").onchange = readNode;
function apply(reset) {
  const id = $("node").value;
  const changed = (k) => $(k).dataset.old !== $(k).value;
  let lines = source.value.split("\n");
  const suffix = lines.splice(latest.tours[0]?.first - 1 || lines.length);
  if (isNative()) {
    const remove = (instruction) =>
      lines.filter((l) => {
        const [key, name] = l.trim().split(/\s+/);
        return key !== instruction || name !== id;
      });
    if (reset || ["fill", "stroke", "ink"].some(changed)) {
      lines = remove("style");
      if (!reset)
        lines.push(
          `style ${id} fill ${$("fill").value} stroke ${$("stroke").value} text ${$("ink").value}`,
        );
    }
    if (reset || changed("x") || changed("y")) {
      lines = placement.write(
        lines,
        id,
        reset ? null : [$("x").value, $("y").value],
      );
    }
    source.value = lines.concat(suffix).join("\n");
    record();
    return;
  }
  if (reset || ["fill", "stroke", "ink"].some(changed)) {
    lines = lines.filter((l) => !l.trim().startsWith("style " + id + " "));
    if (!reset)
      lines.push(
        "    style " +
          id +
          " fill:" +
          $("fill").value +
          ",stroke:" +
          $("stroke").value +
          ",color:" +
          $("ink").value,
      );
  }
  if (reset || changed("x") || changed("y")) {
    lines = placement.write(
      lines,
      id,
      reset ? null : [$("x").value, $("y").value],
    );
  }
  source.value = lines.concat(suffix).join("\n");
  record();
}
$("apply").onclick = () => apply(false);
$("reset").onclick = () => apply(true);
const popupMenus = [
  ["fileOptions", "fileMenu"],
  ["containers", "containerMenu"],
  ["export", "exports"],
  ["theme", "themes"],
  ["editTools", "commands"],
];
function menus(except) {
  for (const [trigger, popup] of popupMenus) {
    if (popup === except) continue;
    $(popup).hidden = true;
    $(trigger).setAttribute("aria-expanded", "false");
  }
}
for (const [trigger, popup] of popupMenus) {
  $(trigger).onclick = () => {
    menus(popup);
    $(popup).hidden = !$(popup).hidden;
    $(trigger).setAttribute("aria-expanded", String(!$(popup).hidden));
  };
}
document.addEventListener("click", (e) => {
  if (!e.target.closest(".drop") || e.target.closest("#saveFile")) menus();
});
document.onkeydown = (e) => {
  if (e.key === "Escape") {
    menus();
    if (!$("editorPage").hidden && document.querySelector("main.full"))
      $("expand").click();
  }
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(source.value);
    toast("Code copied");
  } catch {
    tab(false);
    source.select();
    toast("Code selected. Use your copy shortcut.");
  }
};
function loadSource(name, text, restoring = false) {
  // Opening a template or local upload must never repurpose a linked tab.
  if (!restoring && studio.active().file) return studio.open(name, text);
  if (!restoring) delete studio.active().staticPreview;
  wantedScenario = 0;
  wantedStep = 0;
  $("name").value = name;
  source.value = text;
  source.setSelectionRange(0, 0);
  auto = true;
  tab(false);
  record();
  source.scrollTop = source.scrollLeft = 0;
}
$("open").onclick = () => $("file").click();
$("file").onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  e.target.value = "";
  try {
    const text = await library.readLocal(f);
    loadSource(f.name.replace(/\.[^.]+$/, ""), text);
    studio.active().file = { local: true, path: f.name, saved: text };
    save();
  } catch (err) {
    toast(err.message);
  }
};
function selectLanguage(native) {
  showingNative = native;
  $("search").value = "";
  $("mermaidTemplates").setAttribute("aria-pressed", !native);
  $("nativeTemplates").setAttribute("aria-pressed", native);
  $("hint").textContent = native
    ? "Start with “kermode” and connect nodes with A -> B. Save as .kmd."
    : "Use any supported Mermaid header and save as .mmd.";
  list();
}
$("nativeTemplates").onclick = () => selectLanguage(true);
$("mermaidTemplates").onclick = () => selectLanguage(false);
$("syntax").onclick = $("templates").onclick = () => {
  selectLanguage(isNative());
  dialog.showModal();
  $("search").focus();
};
$("close").onclick = () => dialog.close();
function list() {
  $("list").replaceChildren();
  for (const [key, text] of Object.entries(
    showingNative ? nativeExamples : examples,
  )) {
    if (
      !(key + " " + text.split("\n")[0])
        .toLowerCase()
        .includes($("search").value.toLowerCase())
    )
      continue;
    const b = document.createElement("button");
    b.textContent = key;
    b.onclick = () => {
      dialog.close();
      loadSource(key === "Flowchart" ? "Order fulfillment" : key, text);
    };
    $("list").append(b);
  }
  if (!$("list").children.length)
    $("list").textContent = "No matching templates";
}
$("search").oninput = list;
document.querySelectorAll("[data-ext]").forEach(
  (b) =>
    (b.onclick = async () => {
      menus();
      const ext = b.dataset.ext;
      const name =
        $("name")
          .value.trim()
          .replace(/[^\p{L}\p{N} _-]/gu, "") || "diagram";
      try {
        if (["gif", "mp4", "pdf"].includes(ext))
          toast("Preparing " + ext.toUpperCase() + "…");
        const blob =
          ext === "mmd" || ext === "kmd"
            ? new Blob([source.value], { type: "text/plain" })
            : await (await request(ext)).blob();
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = name + "." + (ext === "animated" ? "animated.svg" : ext);
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 30000);
      } catch (e) {
        toast(e.message);
      }
    }),
);
async function start() {
  [examples, nativeExamples] = await Promise.all(
    ["/examples", "/examples/kermode"].map((url) =>
      fetch(url).then((response) => response.json()),
    ),
  );
  let draft;
  try {
    draft = JSON.parse(localStorage.getItem(projectKey("draft")));
  } catch {}
  draft = studio.restore(draft);
  theme = Object.hasOwn(colors, draft?.theme) ? draft.theme : "bloom";
  loadSource(
    draft?.name ?? "Order fulfillment",
    draft?.source ?? examples.Flowchart,
    true,
  );
}
function importLesson() {
  const lesson = sessionStorage.getItem("lesson");
  if (lesson) {
    sessionStorage.removeItem("lesson");
    loadSource("Practice diagram", lesson);
  }
}
window.addEventListener("pageshow", (e) => {
  if (e.persisted) importLesson();
});
const placement = setupPlacement();
const studio = setupStudio();
const library = setupFiles(studio);
setupImports(studio);
start()
  .then(importLesson)
  .then(library.route)
  .catch((e) => toast(e.message));
