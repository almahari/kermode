// Shared by the editor, guide and standalone HTML. Time is always absolute.
// Re-evaluating visibility and active actions makes backwards seeks deterministic.
function createPlayer(root, data, initial = 0, onChange = () => {}) {
  root.innerHTML = `<div class="stage"></div>
    <div class="walk-panel">
      <div class="walk-header"><span class="walk-count"></span><select aria-label="Scenario"></select></div>
      <div class="walk-copy" aria-live="polite"><strong></strong><p></p><div class="lanes"></div><div class="snippets" hidden></div></div>
      <input aria-label="Playback position" type="range" min="0" step="1" value="0">
      <div class="walk-controls">
        <button title="Restart">↺</button><button title="Previous step">❮</button>
        <button class="play" title="Play">▶</button><button title="Next step">❯</button>
        <output></output><button title="Loop" aria-pressed="false">↻</button>
        <select aria-label="Speed"><option>0.5×</option><option selected>1×</option><option>1.5×</option><option>2×</option><option>3×</option></select>
      </div>
    </div>`;
  const get = (q) => root.querySelector(q);
  const [restart, previous, play, next, loop] = root.querySelectorAll("button");
  const [scenario, speed] = root.querySelectorAll("select");
  const range = get("input"),
    stage = get(".stage");
  data.tours.forEach((t, i) => scenario.add(new Option(t.name, i)));
  stage.style.backgroundColor = data.background || "";
  const ns = "http://www.w3.org/2000/svg";
  // Only import passive geometry and text, never scripts, links or CSS from the diagram.
  const allowed = new Set(
    "svg g rect path polygon polyline line circle ellipse text tspan defs marker clipPath title desc".split(
      " ",
    ),
  );
  const attrs = new Set(
    "id class data-id d points x y x1 y1 x2 y2 cx cy width height r rx ry fill stroke opacity transform fill-opacity stroke-opacity stroke-width stroke-dasharray stroke-linecap stroke-linejoin viewBox marker-start marker-end markerWidth markerHeight refX refY orient markerUnits font-family font-size font-weight font-style text-anchor dominant-baseline dx dy clip-path".split(
      " ",
    ),
  );
  function clone(n) {
    if (n.nodeType === 3) return document.createTextNode(n.data);
    if (!allowed.has(n.localName)) return document.createTextNode("");
    const el = document.createElementNS(ns, n.localName);
    for (const a of n.attributes)
      if (
        attrs.has(a.name) &&
        (!/url\s*\(/i.test(a.value) || /^url\(#[\w-]+\)$/.test(a.value))
      )
        el.setAttribute(a.name, a.value);
    for (const child of n.childNodes) el.append(clone(child));
    return el;
  }
  const svg = clone(
    new DOMParser().parseFromString(data.svg, "image/svg+xml").documentElement,
  );
  stage.append(svg);
  const original = svg.getAttribute("viewBox"),
    box = original.split(/\s+/).map(Number);
  const nodes = [...svg.querySelectorAll("g[data-id]")].filter((g) =>
    Object.hasOwn(data.scene.nodes, g.dataset.id),
  );
  const overlay = document.createElementNS(ns, "g");
  svg.append(overlay);
  const make = (type, attr) => {
    const el = document.createElementNS(ns, type);
    for (const [k, v] of Object.entries(attr)) el.setAttribute(k, v);
    overlay.append(el);
    return el;
  };
  const clock = (ms) =>
    Math.floor(ms / 60000) +
    ":" +
    String(Math.floor(ms / 1000) % 60).padStart(2, "0");
  let tour,
    time = 0,
    playing = false,
    frame,
    then,
    step = -1,
    last = "";
  function showSnippets(snippets) {
    const panel = get(".snippets");
    panel.replaceChildren();
    panel.hidden = !snippets.length;
    get(".walk-copy").scrollTop = 0;
    if (panel.hidden) return;
    const bar = document.createElement("div");
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    const copy = document.createElement("button");
    pre.tabIndex = 0;
    pre.append(code);
    pre.onpointerdown = pause;
    panel.append(bar, pre);
    const buttons = snippets.map(({ language }, i) => {
      const button = document.createElement("button");
      const label = /^logs?$/i.test(language) ? "Logs" : language || "Code";
      button.textContent = (snippets.length > 1 ? i + 1 + " · " : "") + label;
      button.onclick = () => {
        pause();
        select(i);
      };
      bar.append(button);
      return button;
    });
    function select(i) {
      buttons.forEach((b, j) => b.setAttribute("aria-pressed", i === j));
      code.textContent = snippets[i].text;
      pre.scrollTop = pre.scrollLeft = 0;
      copy.textContent = "Copy";
    }
    copy.onclick = async () => {
      pause();
      try {
        await navigator.clipboard.writeText(code.textContent);
        copy.textContent = "Copied";
      } catch {
        window.getSelection().selectAllChildren(code);
        copy.textContent = "Selected";
      }
    };
    bar.append(copy);
    select(0);
  }
  function display(t, force = -1, hold = false) {
    time = Math.max(0, Math.min(t, tour.duration));
    range.value = time;
    const at = Math.max(
      0,
      Math.min(time - (hold ? 0.001 : 0), tour.duration - 0.001),
    );
    const idx =
      force >= 0
        ? force
        : Math.max(
            0,
            tour.steps.findLastIndex((s) => s.start <= at),
          );
    const active = tour.events.filter((e) => e.start <= at && at < e.end);
    const signature = active
      .map((e) => e.start + "-" + e.end + "-" + e.from)
      .join(",");
    if (step !== idx || signature !== last) {
      if (step !== idx) showSnippets(tour.steps[idx].snippets);
      step = idx;
      last = signature;
      const s = tour.steps[idx];
      get(".walk-count").textContent =
        "Step " + (idx + 1) + " of " + tour.steps.length;
      get(".walk-copy strong").textContent = s.title;
      get(".walk-copy p").textContent = s.description;
      get(".lanes").replaceChildren();
      for (const e of active) {
        if (!e.branch && !e.description) continue;
        const badge = document.createElement("span");
        badge.style.borderColor = e.color;
        badge.textContent = [e.branch, e.description]
          .filter(Boolean)
          .join(" · ");
        get(".lanes").append(badge);
      }
    }
    get("output").textContent = clock(time) + " / " + clock(tour.duration);
    previous.disabled = idx === 0;
    next.disabled = idx === tour.steps.length - 1;
    overlay.replaceChildren();
    const hidden = new Set(),
      lit = new Set();
    for (const e of tour.events) {
      if (e.start > at) break;
      if (e.action === "hide") hidden.add(e.from);
      if (e.action === "show") hidden.delete(e.from);
    }
    svg.setAttribute("viewBox", original);
    for (const e of active) {
      const progress = (at - e.start) / (e.end - e.start);
      const color = e.color;
      const ring = (id) => {
        if (hidden.has(id) || lit.has(id)) return;
        lit.add(id);
        const [x, y, w, h] = data.scene.nodes[id];
        const pad =
          e.action === "pulse" ? 6 + 4 * Math.sin(progress * 4 * Math.PI) : 5;
        make("rect", {
          x: x - w / 2 - pad,
          y: y - h / 2 - pad,
          width: w + 2 * pad,
          height: h + 2 * pad,
          rx: 13,
          fill: "none",
          stroke: color,
          "stroke-width": 3,
        });
        if (e.action === "zoom") {
          const factor = Math.max(0.58, (w + 32) / box[2], (h + 32) / box[3]);
          svg.setAttribute(
            "viewBox",
            [
              x - (box[2] * factor) / 2,
              y - (box[3] * factor) / 2,
              box[2] * factor,
              box[3] * factor,
            ].join(" "),
          );
        }
      };
      ring(e.from);
      if (e.action === "flow") {
        ring(e.to);
        const path = make("path", {
          d: data.scene.edges[e.edge][2],
          stroke: color,
          fill: "none",
          "stroke-width": 3,
          "stroke-linecap": "round",
        });
        const p = path.getPointAtLength(
          path.getTotalLength() * (e.reverse ? 1 - progress : progress),
        );
        make("circle", {
          cx: p.x,
          cy: p.y,
          r: 7,
          fill: color,
          stroke: "white",
          "stroke-width": 2,
        });
      }
    }
    for (const n of nodes) {
      const id = n.dataset.id;
      n.style.opacity = hidden.has(id)
        ? "0"
        : !lit.size || lit.has(id)
          ? "1"
          : ".38";
    }
    onChange({ time, step, index: scenario.selectedIndex, playing, tour });
  }
  function pause() {
    cancelAnimationFrame(frame);
    playing = false;
    play.textContent = "▶";
    play.title = "Play";
  }
  function tick(now) {
    const to = time + (now - then) * parseFloat(speed.value);
    then = now;
    const gate = tour.pauses.find((p) => p > time && p <= to);
    if (gate !== undefined) {
      pause();
      display(gate, -1, true);
      get(".walk-count").textContent += " · Press play to continue";
      return;
    }
    if (to >= tour.duration) {
      if (loop.getAttribute("aria-pressed") === "true") display(0);
      else {
        pause();
        display(tour.duration);
        return;
      }
    } else display(to);
    frame = requestAnimationFrame(tick);
  }
  function seek(t, idx = -1) {
    pause();
    display(t, idx);
  }
  function jump(idx) {
    if (tour.steps[idx]) seek(tour.steps[idx].start, idx);
  }
  play.onclick = () => {
    if (playing) {
      pause();
      return;
    }
    if (time >= tour.duration) display(0);
    else if (tour.pauses.includes(time)) {
      step = -1;
      display(time);
    }
    playing = true;
    play.textContent = "Ⅱ";
    play.title = "Pause";
    then = performance.now();
    frame = requestAnimationFrame(tick);
  };
  loop.onclick = () =>
    loop.setAttribute(
      "aria-pressed",
      loop.getAttribute("aria-pressed") !== "true",
    );
  previous.onclick = () => jump(step - 1);
  next.onclick = () => jump(step + 1);
  restart.onclick = () => jump(0);
  range.oninput = () => seek(+range.value);
  function choose(idx) {
    scenario.selectedIndex = idx;
    tour = data.tours[idx];
    range.max = tour.duration;
    step = -1;
    last = "";
    jump(0);
  }
  scenario.onchange = () => choose(scenario.selectedIndex);
  choose(initial);
  return {
    pause,
    seek,
    jump,
    choose,
    get index() {
      return scenario.selectedIndex;
    },
    get time() {
      return time;
    },
    get step() {
      return step;
    },
  };
}
