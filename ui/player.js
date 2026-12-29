function passiveSvg(markup, makeLink) {
  const ns = "http://www.w3.org/2000/svg";
  // Only import passive geometry and text. A reader may supply its own
  // validated file links. Never copy link attributes or event handlers.
  const allowed = new Set(
    "svg g rect path polygon polyline line circle ellipse text tspan defs marker clipPath title desc".split(
      " ",
    ),
  );
  const attrs = new Set(
    "id class data-id data-kind data-owner d points x y x1 y1 x2 y2 cx cy width height r rx ry fill stroke opacity transform fill-opacity stroke-opacity stroke-width stroke-dasharray stroke-linecap stroke-linejoin viewBox marker-start marker-end markerWidth markerHeight refX refY orient markerUnits font-family font-size font-weight font-style text-anchor dominant-baseline dx dy clip-path".split(
      " ",
    ),
  );
  function clone(n) {
    if (n.nodeType === 3) return document.createTextNode(n.data);
    if (n.localName === "a") {
      const group = makeLink?.(n) || document.createElementNS(ns, "g");
      for (const child of n.childNodes) group.append(clone(child));
      return group;
    }
    if (!allowed.has(n.localName)) return document.createTextNode("");
    const el = document.createElementNS(ns, n.localName);
    for (const a of n.attributes)
      if (
        attrs.has(a.name) &&
        (!/url\s*\(/i.test(a.value) || /^url\(#[\w-]+\)$/.test(a.value))
      )
        el.setAttribute(a.name, a.value);
    const link = n.localName === "g" && makeLink?.(n);
    if (link) el.append(link);
    for (const child of n.childNodes) (link || el).append(clone(child));
    return el;
  }
  return clone(
    new DOMParser().parseFromString(markup, "image/svg+xml").documentElement,
  );
}

function addPlayerText(parent, tag, text, cls = "") {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  parent.append(el);
  return el;
}

// Shared by the editor, guide and standalone HTML. Time is always absolute.
// Re-evaluating visibility and active actions makes backwards seeks deterministic.
function createPlayer(root, data, initial = 0, onChange = () => {}, makeLink) {
  root.innerHTML = `<div class="stage"></div>
    <div class="walk-panel">
      <div class="walk-header">
        <button class="walk-all" aria-haspopup="dialog">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
            <path d="M2 3h1m3 0h8M2 8h1m3 0h8M2 13h1m3 0h8"/>
          </svg>All steps
        </button>
        <span class="walk-count"></span><select aria-label="Scenario"></select>
      </div>
      <div class="walk-copy" aria-live="polite"><strong></strong><p></p><div class="lanes"></div><div class="scene-info" hidden></div><div class="snippets" hidden></div></div>
      <input aria-label="Playback position" type="range" min="0" step="1" value="0">
      <div class="walk-controls">
        <button title="Restart">↺</button><button title="Previous step">❮</button>
        <button class="play" title="Play">▶</button><button title="Next step">❯</button>
        <output></output><button title="Loop" aria-pressed="false">↻</button>
        <select aria-label="Speed"><option>0.5×</option><option selected>1×</option><option>1.5×</option><option>2×</option><option>3×</option></select>
      </div>
      <dialog class="walk-overview" aria-label="Walkthrough steps">
        <div>
          <div><small></small><strong></strong></div>
          <div class="walk-overview-tools">
            <button class="walk-toggle-snippets" hidden>Hide code &amp; logs</button>
          </div>
          <button class="walk-close" aria-label="Close step list">×</button>
        </div>
        <ol></ol>
      </dialog>
    </div>`;
  const get = (q) => root.querySelector(q);
  const [restart, previous, play, next, loop] = root.querySelectorAll(
    ".walk-controls button",
  );
  const scenario = get(".walk-header select");
  const speed = get(".walk-controls select");
  const scenes = createScenePanel(root, data, pause, choose, speed);
  const range = get("input"),
    stage = get(".stage");
  data.tours.forEach((t, i) => scenario.add(new Option(t.name, i)));
  stage.style.backgroundColor = data.background || "";
  const ns = "http://www.w3.org/2000/svg";
  const svg = passiveSvg(data.svg, makeLink);
  stage.append(svg);
  const original = svg.getAttribute("viewBox"),
    box = original.split(/\s+/).map(Number);
  const groups = data.scene.groups || [],
    owned = [...svg.querySelectorAll("g[data-owner]")];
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
  function visibleSnippets(step) {
    return step.snippets.filter(
      (s) => !["scene", "narration"].includes(s.language),
    );
  }
  function snippetLabel(language) {
    return /^logs?$/i.test(language) ? "Logs" : language || "Code";
  }
  function snippetPanel(panel) {
    const bar = document.createElement("div");
    const pre = document.createElement("pre");
    const code = document.createElement("code");
    const copy = document.createElement("button");
    pre.tabIndex = 0;
    pre.append(code);
    pre.onpointerdown = pause;
    panel.append(bar, pre);
    copy.textContent = "Copy";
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
    return { bar, code, pre, copy };
  }
  function showSnippets(snippets) {
    const panel = get(".walk-copy .snippets");
    panel.replaceChildren();
    panel.hidden = !snippets.length;
    get(".walk-copy").scrollTop = 0;
    if (panel.hidden) return;
    const { bar, code, pre, copy } = snippetPanel(panel);
    const buttons = snippets.map(({ language }, i) => {
      const button = document.createElement("button");
      button.textContent =
        (snippets.length > 1 ? i + 1 + " · " : "") + snippetLabel(language);
      button.onclick = () => {
        pause();
        select(i);
      };
      bar.insertBefore(button, copy);
      return button;
    });
    function select(i) {
      buttons.forEach((b, j) => b.setAttribute("aria-pressed", i === j));
      scenes.code(code, snippets[i].text);
      pre.scrollTop = pre.scrollLeft = 0;
      copy.textContent = "Copy";
    }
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
      if (step !== idx) {
        scenes.show(idx, time, playing);
        showSnippets(visibleSnippets(tour.steps[idx]));
      }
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
    scenes.update(time);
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
    for (const wrapper of owned)
      wrapper.style.display = hidden.has(wrapper.dataset.owner) ? "none" : "";
    for (const g of groups)
      if (hidden.has(g.id)) for (const id of g.members) hidden.add(id);
    svg.setAttribute("viewBox", original);
    for (const e of active) {
      if (hidden.has(e.from) || hidden.has(e.to)) continue;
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
        scenes.packet(make, p, color);
      }
    }
    for (const g of groups)
      if (lit.has(g.id)) for (const id of g.members) lit.add(id);
    for (const g of groups)
      if (g.members.some((id) => lit.has(id))) lit.add(g.id);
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
    scenes.pause();
    cancelAnimationFrame(frame);
    playing = false;
    play.textContent = "▶";
    play.title = "Play";
  }
  function tick(now) {
    const to = time + (now - then) * parseFloat(speed.value);
    then = now;
    const gate = scenes.gates.find((p) => p.time > time && p.time <= to);
    if (gate !== undefined) {
      pause();
      display(gate.time, -1, gate.hold);
      get(".walk-count").textContent += gate.choice
        ? " · Choose a path"
        : " · Press play to continue";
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
  const overview = get(".walk-overview");
  const list = overview.querySelector("ol");
  const overviewScenario = scenario.cloneNode(true);
  if (data.tours.length > 1) {
    overviewScenario.setAttribute("aria-label", "Walkthrough scenario");
    overviewScenario.onchange = () => choose(overviewScenario.selectedIndex);
    get(".walk-overview-tools").prepend(overviewScenario);
  }
  get(".walk-close").onclick = () => overview.close();
  const toggleSnippets = get(".walk-toggle-snippets");
  toggleSnippets.onclick = () => {
    const hidden = list.classList.toggle("summary-only");
    toggleSnippets.textContent = hidden
      ? "Show code & logs"
      : "Hide code & logs";
    list.querySelector("[aria-current]").scrollIntoView({ block: "nearest" });
  };
  overview.onclose = () => {
    if (!overview.open) list.replaceChildren();
  };
  overview.onkeydown = (event) => {
    // Escape dismisses the dialog without leaving preview-only mode.
    if (event.key === "Escape") event.stopPropagation();
  };
  function showPaths(item, i, eventsByBranch) {
    const branches = tour.steps[i].branches || [];
    const choices = scenes.choices(i);
    if (!branches.length && !choices.length) return;
    const paths = document.createElement("div");
    paths.className = "walk-paths";
    item.append(paths);
    if (branches.length) addPlayerText(paths, "small", "Branches");
    const parents = new Map();
    branches.forEach((branch, j) => {
      const row = addPlayerText(
        parents.get(branch.parent) || paths,
        "div",
        "",
        "walk-branch",
      );
      parents.set(branch.id, row);
      const events = eventsByBranch.get(branch.id) || [];
      row.style.borderColor = branch.color || events[0]?.color || "#7445ee";
      addPlayerText(row, "b", branch.name || "Branch " + (j + 1));
      if (branch.description) addPlayerText(row, "div", branch.description);
      for (const e of events) {
        const action = e.to ? e.from + " → " + e.to : e.action + " " + e.from;
        const line = addPlayerText(row, "div", action, "walk-action");
        addPlayerText(line, "small", (e.end - e.start) / 1000 + "s");
        if (e.description && e.description !== branch.description)
          addPlayerText(row, "div", e.description);
      }
    });
    if (choices.length) addPlayerText(paths, "small", "Choices");
    for (const [label, target] of choices) {
      const button = addPlayerText(
        paths,
        "button",
        label + " → " + target,
        "choice",
      );
      button.onclick = () => {
        overview.close();
        choose(data.tours.findIndex((t) => t.name === target));
      };
    }
  }
  function renderOverview() {
    overview.querySelector("strong").textContent = tour.name;
    overview.querySelector("small").textContent =
      tour.steps.length === 1 ? "1 step" : tour.steps.length + " steps";
    list.replaceChildren();
    const eventsByBranch = new Map();
    for (const event of tour.events) {
      if (!event.branchId) continue;
      if (!eventsByBranch.has(event.branchId))
        eventsByBranch.set(event.branchId, []);
      eventsByBranch.get(event.branchId).push(event);
    }
    tour.steps.forEach((s, i) => {
      const { title, description, start, end } = s;
      const item = document.createElement("li");
      const button = document.createElement("button");
      button.innerHTML =
        '<span class="walk-number"></span><b></b><small></small><span class="walk-description"></span>';
      button.querySelector(".walk-number").textContent = i + 1;
      button.querySelector("b").textContent = title;
      button.querySelector(".walk-description").textContent = description;
      button.querySelector("small").textContent = (end - start) / 1000 + "s";
      if (i === step) button.setAttribute("aria-current", "step");
      button.onclick = () => {
        overview.close();
        jump(i);
      };
      item.append(button);
      showPaths(item, i, eventsByBranch);
      for (const snippet of visibleSnippets(s)) {
        const panel = document.createElement("div");
        panel.className = "snippets";
        const { bar, code } = snippetPanel(panel);
        bar.prepend(snippetLabel(snippet.language));
        code.textContent = snippet.text;
        item.append(panel);
      }
      list.append(item);
    });
    toggleSnippets.hidden = !list.querySelector(".snippets");
    list.scrollTop = 0;
  }
  get(".walk-all").onclick = () => {
    pause();
    renderOverview();
    overview.showModal();
    list.querySelector("[aria-current]").focus();
  };
  play.onclick = () => {
    if (playing) {
      pause();
      return;
    }
    if (time >= tour.duration) display(0);
    else if (scenes.gates.some((g) => g.time === time && g.hold)) {
      step = -1;
      display(time);
    }
    playing = true;
    scenes.play(time);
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
    if (!data.tours[idx]) return;
    scenario.selectedIndex = idx;
    overviewScenario.selectedIndex = idx;
    tour = data.tours[idx];
    scenes.load(tour);
    range.max = tour.duration;
    step = -1;
    last = "";
    jump(0);
    if (overview.open) renderOverview();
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

// Reconstruct state from the selected scenario on every step change, so
// seeking backwards cannot leave future records or messages on screen.
function createScenePanel(root, data, pause, choose, speed) {
  const panel = root.querySelector(".scene-info");
  let steps,
    states,
    gates = [],
    at = 0,
    state = {},
    voice,
    enabled = false,
    ctx,
    clock = 0,
    lines = [],
    highlight = -1,
    details,
    paused = true;
  const printable = (value) =>
    typeof value === "string" ? value : JSON.stringify(value);
  const audio = addPlayerText(
    root.querySelector(".walk-header"),
    "button",
    "Sound off",
    "walk-audio",
  );
  audio.hidden = !data.tours.some((t) =>
    t.steps.some((s) =>
      s.snippets.some((b) => ["scene", "narration"].includes(b.language)),
    ),
  );
  audio.setAttribute("aria-pressed", "false");
  function stop() {
    voice?.pause();
    paused = true;
  }
  function play(time) {
    paused = false;
    if (!enabled) return;
    if (voice) {
      voice.playbackRate = Number.parseFloat(speed.value);
      voice.currentTime = Math.max(0, (time - steps[at].start) / 1000);
      voice.play().catch(() => {
        audio.title = "Unable to play this recording in this browser.";
      });
    } else if (ctx && state.status) {
      const osc = ctx.createOscillator(),
        gain = ctx.createGain();
      osc.frequency.value = /error|timeout|failure/i.test(state.status)
        ? 196
        : 523;
      osc.connect(gain).connect(ctx.destination);
      gain.gain.setValueAtTime(0.045, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.16);
      osc.start();
      osc.stop(ctx.currentTime + 0.17);
    }
  }
  speed.onchange = () => {
    if (voice) voice.playbackRate = Number.parseFloat(speed.value);
  };
  audio.onclick = () => {
    enabled = !enabled;
    audio.setAttribute("aria-pressed", enabled);
    audio.textContent = enabled ? "Sound on" : "Sound off";
    if (!enabled) {
      voice?.pause();
      return;
    }
    if (window.AudioContext) {
      ctx ??= new AudioContext();
      ctx.resume();
    }
    if (!paused) play(clock);
  };
  function load(tour) {
    steps = tour.steps;
    states = steps.map((s) => {
      const scene = s.snippets.find((b) => b.language === "scene");
      return scene ? JSON.parse(scene.text) : {};
    });
    gates = tour.pauses.map((time) => ({ time, hold: true }));
    states.forEach((s, i) => {
      if (s.breakpoint) gates.push({ time: steps[i].start, hold: false });
      if (Object.keys(s.choices || {}).length)
        gates.push({ time: steps[i].end, hold: true, choice: true });
    });
    gates.sort((a, b) => a.time - b.time);
  }
  function show(i, time, playing) {
    at = i;
    state = states[i];
    lines = [];
    highlight = -1;
    details = null;
    stop();
    const recording = steps[i].snippets.find((s) => s.language === "narration");
    voice = recording ? new Audio(recording.text) : null;
    if (playing) play(time);
    panel.replaceChildren();
    const vars = new Map(),
      queues = new Map(),
      tables = new Map(),
      previousQueues = new Map();
    let trace;
    for (let j = 0; j <= i; j++) {
      const entry = states[j];
      trace = entry.traceId ?? trace;
      for (const [key, value] of Object.entries(entry.variables || {})) {
        if (value === null) vars.delete(key);
        else vars.set(key, value);
      }
      for (const [key, value] of Object.entries(entry.queue || {})) {
        if (j === i) previousQueues.set(key, queues.get(key) || []);
        queues.set(key, value);
      }
      for (const [table, changes] of Object.entries(entry.database || {})) {
        if (!tables.has(table)) tables.set(table, new Map());
        const rows = tables.get(table);
        for (const [id, row] of Object.entries(changes)) {
          if (row === null) rows.delete(id);
          else rows.set(id, row);
        }
      }
    }
    if (state.status)
      addPlayerText(
        panel,
        "span",
        state.status,
        /error|timeout|failure/i.test(state.status) ? "failed" : "ok",
      );
    if (trace) addPlayerText(panel, "span", "Trace " + trace);
    if (state.breakpoint) addPlayerText(panel, "span", "Breakpoint");
    if (recording) addPlayerText(panel, "span", "Narration");
    for (const [key, value] of vars)
      addPlayerText(panel, "span", key + " = " + printable(value));
    for (const [key, values] of queues) {
      const row = addPlayerText(panel, "div", "", "queue");
      addPlayerText(row, "b", key + "  ·  " + values.length);
      const before = (previousQueues.get(key) ?? values).map(printable);
      for (const value of values) {
        const label = printable(value),
          existing = before.indexOf(label);
        addPlayerText(row, "span", label, existing < 0 ? "entering" : "");
        if (existing >= 0) before.splice(existing, 1);
      }
      for (const label of before)
        addPlayerText(row, "span", label + " →", "leaving");
    }
    for (const [name, rows] of tables) {
      const table = addPlayerText(panel, "table", "");
      addPlayerText(table, "caption", name + " · " + rows.size + " rows");
      for (const [id, value] of rows) {
        const row = table.insertRow();
        row.insertCell().textContent = id;
        row.insertCell().textContent = printable(value);
        if (Object.hasOwn(state.database?.[name] || {}, id))
          row.className = "changed";
      }
      for (const [id, value] of Object.entries(state.database?.[name] || {})) {
        if (value === null) {
          const row = table.insertRow();
          row.className = "removed";
          row.insertCell().textContent = id;
          row.insertCell().textContent = "Deleted";
        }
      }
    }
    for (const [label, target] of choices(i)) {
      const b = addPlayerText(panel, "button", label + " →", "choice");
      b.onclick = () => choose(data.tours.findIndex((t) => t.name === target));
    }
    for (const field of ["request", "response", "payload"]) {
      if (!Object.hasOwn(state, field)) continue;
      const item = addPlayerText(panel, "details", "");
      details ??= item;
      addPlayerText(item, "summary", field[0].toUpperCase() + field.slice(1));
      addPlayerText(item, "pre", JSON.stringify(state[field], null, 2));
      item.querySelector("summary").onclick = pause;
    }
    panel.hidden = !panel.childElementCount;
  }
  function choices(i) {
    return Object.entries(states[i].choices || {});
  }
  function code(el, text) {
    el.replaceChildren();
    highlight = -1;
    lines = [];
    if (!state.lines?.length) {
      el.textContent = text;
      return;
    }
    lines = text
      .split("\n")
      .map((line, i) => addPlayerText(el, "span", (i ? "\n" : "") + line));
    update(clock);
  }
  function update(time) {
    clock = time;
    if (!lines.length) return;
    const s = steps[at];
    const fraction = Math.max(
      0,
      Math.min(0.999999, (time - s.start) / Math.max(1, s.end - s.start)),
    );
    const next = state.lines[Math.floor(fraction * state.lines.length)] - 1;
    if (highlight === next) return;
    lines[highlight]?.classList.remove("executing");
    highlight = next;
    const line = lines[next];
    if (line) {
      line.classList.add("executing");
      const pre = line.closest("pre");
      pre.scrollTop +=
        line.getBoundingClientRect().bottom -
        pre.getBoundingClientRect().top -
        pre.clientHeight / 2;
    }
  }
  function packet(make, p, color) {
    if (!details) return;
    const label =
      state.request?.method ||
      state.response?.status ||
      state.payload?.operation ||
      details.firstChild.textContent;
    const text = make("text", {
      x: p.x,
      y: p.y - 12,
      fill: color,
      "font-size": 12,
      "font-weight": "bold",
      "text-anchor": "middle",
      stroke: "white",
      "stroke-width": 3,
      "paint-order": "stroke",
    });
    text.textContent = String(label).slice(0, 18);
    text.style.cursor = "pointer";
    text.onclick = () => {
      pause();
      details.open = true;
      details.scrollIntoView({ block: "nearest" });
    };
  }
  return {
    load,
    show,
    choices,
    code,
    update,
    packet,
    play,
    pause: stop,
    get gates() {
      return gates;
    },
  };
}
