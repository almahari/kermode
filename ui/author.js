"use strict";
function mountWalk(data) {
  const has = data.tours.length > 0;
  $("player").hidden = !has;
  $("canvas").hidden = has;
  $("tourExports").hidden = !has;
  player?.pause();
  player = null;
  const pane = $("author");
  pane.replaceChildren();
  let selected = -1;
  if (!has) {
    nextJump = null;
    const supported =
      data.kind === "flowchart" && Object.keys(data.scene.nodes).length;
    pane.innerHTML = `<div class="walk-empty"><img src="/bear.png" alt=""><h2>Tell the story behind the arrows</h2><p></p><button class="primary">Create walkthrough</button><button>Try the login example</button><a href="/help#walkthrough">Learn about parallel flows →</a></div>`;
    pane.querySelector("p").textContent = supported
      ? "Add steps with a moving dot, a highlight or a pause. The code updates as you go."
      : "Open a Kermode flow or Mermaid flowchart to create a walkthrough.";
    const [add, sample] = pane.querySelectorAll("button");
    add.disabled = !supported;
    add.onclick = () => editStep(null, null);
    sample.onclick = () => {
      loadSource(
        "Login walkthrough",
        (isNative() ? nativeExamples : examples)["Login walkthrough"],
      );
      tab(false, true);
    };
    return;
  }
  const jump = nextJump ?? wantedStep;
  nextJump = null;
  const idx = Math.min(wantedScenario, data.tours.length - 1);
  player = createPlayer(
    $("player"),
    data,
    idx,
    ({ tour, index, time, step }) => {
      wantedScenario = index;
      wantedStep = step;
      if (selected !== index) {
        selected = index;
        buildAuthor(tour);
      }
      pane
        .querySelectorAll(".step-row")
        .forEach((r, i) => r.classList.toggle("current", i === step));
      $("playhead").style.left = (time / tour.duration) * 100 + "%";
    },
  );
  if (jump) player.jump(jump);
}
function buildAuthor(tour) {
  const pane = $("author");
  pane.innerHTML = `<div class="row"><h3>Scenarios</h3><button id="newTour">+ New scenario</button></div>
    <div class="row"><select aria-label="Edit scenario" id="editTour"></select><button id="removeTour">Delete</button></div>
    <div class="row"><h3>Timeline</h3><small></small></div>
    <div class="tracks"><div id="playhead"></div></div>
    <div class="row"><h3>Steps</h3><button id="newStep" class="primary">+ Add step</button></div>
    <div id="steps"></div><p>Drag to reorder. Select a step to preview it.</p><a href="/help#walkthrough">Walkthrough guide →</a>`;
  latest.tours.forEach((t, i) => $("editTour").add(new Option(t.name, i)));
  $("editTour").selectedIndex = wantedScenario;
  $("editTour").onchange = () => player.choose($("editTour").selectedIndex);
  $("newTour").onclick = () => editStep(null, null);
  $("removeTour").onclick = () => replaceLines(tour.first, tour.last, [], 0, 0);
  $("newStep").onclick = () => editStep(tour, null);
  pane.querySelector("small").textContent = tour.duration / 1000 + " seconds";
  const ends = [];
  for (const e of tour.events) {
    let lane = ends.findIndex((t) => t <= e.start);
    if (lane < 0) lane = ends.length;
    ends[lane] = e.end;
    const bar = document.createElement("button");
    bar.textContent = e.branch || e.from + (e.to ? " → " + e.to : "");
    bar.title =
      bar.textContent +
      " · " +
      e.action +
      " · " +
      (e.end - e.start) / 1000 +
      "s";
    bar.onclick = () => player.seek(e.start);
    Object.assign(bar.style, {
      background: e.color,
      left: (e.start / tour.duration) * 100 + "%",
      width: ((e.end - e.start) / tour.duration) * 100 + "%",
      top: lane * 26 + 4 + "px",
    });
    pane.querySelector(".tracks").append(bar);
  }
  pane.querySelector(".tracks").style.height =
    8 + Math.max(1, ends.length) * 26 + "px";
  const lines = source.value.split("\n");
  const separate = tour.steps.every(
    (s, i) =>
      s.first > tour.first &&
      s.last < tour.last &&
      (!i || s.first > tour.steps[i - 1].last),
  );
  if (!separate) {
    $("newStep").disabled = true;
    $("newStep").title = "Use separate lines for each block to add steps here.";
  }
  let dragging = -1;
  function move(from, to) {
    if (
      !separate ||
      from === to ||
      from < 0 ||
      to < 0 ||
      to >= tour.steps.length
    )
      return;
    const blocks = tour.steps.map((s) => lines.slice(s.first - 1, s.last));
    blocks.splice(to, 0, blocks.splice(from, 1)[0]);
    const result = [...lines];
    tour.steps.forEach((_, i) => {
      // Rewrite only the step blocks, preserving comments between steps.
      const idx = tour.steps.length - 1 - i,
        old = tour.steps[idx];
      result.splice(old.first - 1, old.last - old.first + 1, ...blocks[idx]);
    });
    changeSource(result, wantedScenario, to);
  }
  tour.steps.forEach((s, i) => {
    const row = document.createElement("div");
    row.className = "step-row";
    row.draggable = separate;
    row.innerHTML = `<button class="jump"></button><small></small><button title="Move up">↑</button><button title="Move down">↓</button><button>Edit</button><button title="Remove step">×</button>`;
    const [jump, up, down, edit, remove] = row.querySelectorAll("button");
    jump.textContent = i + 1 + ". " + s.title;
    jump.onclick = () => player.jump(i);
    row.querySelector("small").textContent = (s.end - s.start) / 1000 + "s";
    up.disabled = !separate || !i;
    down.disabled = !separate || i === tour.steps.length - 1;
    up.onclick = () => move(i, i - 1);
    down.onclick = () => move(i, i + 1);
    edit.onclick = () => {
      if (!separate || s.first === s.last) {
        tab(false);
        source.focus();
        toast("Edit compact steps in Code");
        return;
      }
      editStep(tour, i);
    };
    remove.disabled = tour.steps.length === 1 || !separate;
    remove.onclick = () =>
      replaceLines(s.first, s.last, [], wantedScenario, Math.max(0, i - 1));
    row.ondragstart = (event) => {
      dragging = i;
      event.dataTransfer.setData("text/plain", String(i));
    };
    row.ondragover = (event) => event.preventDefault();
    row.ondrop = (event) => {
      event.preventDefault();
      move(dragging, i);
    };
    row.ondragend = () => (dragging = -1);
    $("steps").append(row);
  });
}
function changeSource(lines, index, step) {
  wantedScenario = index;
  source.value = lines.join("\n");
  record();
  nextJump = step;
}
let nextJump = null;
function replaceLines(first, last, added, index, step) {
  const lines = source.value.split("\n");
  lines.splice(first - 1, last - first + 1, ...added);
  changeSource(lines, index, step);
}
function addSnippet(language, text = "") {
  const field = $("snippetEditor").content.firstElementChild.cloneNode(true);
  const logs = /^logs?$/i.test(language);
  const voice = language === "narration",
    scene = language === "scene";
  const kind = voice
    ? "Narration"
    : scene
      ? "Scene JSON"
      : logs
        ? "Logs"
        : "Code";
  field.querySelector("legend").textContent = kind;
  const input = field.querySelector("input");
  input.hidden = logs || scene || voice;
  input.value = language;
  const area = field.querySelector("textarea");
  area.value = text;
  if (voice) {
    area.hidden = true;
    const preview = document.createElement("audio");
    preview.controls = true;
    preview.src = text;
    field.append(preview);
  }
  if (scene) {
    area.rows = 8;
    const note = document.createElement("p");
    note.textContent =
      "Use JSON for request, response, payload, variables, traceId, status, queue, database, lines, breakpoint or choices. Each choice points to a scenario name.";
    field.append(note);
  }
  area.setAttribute("aria-label", kind);
  area.placeholder = logs
    ? "Paste log lines with sensitive data removed"
    : "Paste code here";
  field.querySelector("button").onclick = () => field.remove();
  $("stepSnippets").append(field);
  return area;
}
function writeSnippets(block) {
  for (const field of $("stepSnippets").children) {
    const lines = field.querySelector("textarea").value.split("\n");
    const language = field.querySelector("input").value.trim();
    // Use a longer delimiter when the snippet itself contains a fence.
    let fence = "```";
    for (const line of lines) {
      const trimmed = line.trim();
      if (/^`+$/.test(trimmed) && trimmed.length >= fence.length)
        fence = trimmed + "`";
    }
    block.push("    " + fence + language);
    for (const line of lines) block.push("    " + line);
    block.push("    " + fence);
  }
}
function editStep(tour, i) {
  player?.pause();
  const s = i === null ? null : tour.steps[i];
  const lines = source.value.split("\n");
  const form = $("stepForm"),
    modal = $("editStep");
  form.reset();
  $("stepError").textContent = "";
  $("scenarioLabel").hidden = !!tour;
  $("scenarioName").required = !tour;
  $("scenarioName").value =
    tour?.name || "Scenario " + (latest.tours.length + 1);
  $("stepTitle").value = s?.title || "";
  $("stepText").value = s?.description || "";
  $("stepSnippets").replaceChildren();
  $("addCode").onclick = () => addSnippet("").focus();
  $("addLogs").onclick = () => addSnippet("log").focus();
  $("addScene").onclick = () => {
    const existing = $("stepSnippets").querySelector(
      '[aria-label="Scene JSON"]',
    );
    (
      existing ||
      addSnippet(
        "scene",
        JSON.stringify(
          {
            traceId: "demo-1",
            request: { method: "GET", path: "/orders" },
            variables: { attempt: 1 },
            status: "ok",
            lines: [1, 2],
            breakpoint: false,
          },
          null,
          2,
        ),
      )
    ).focus();
  };
  $("addVoice").onclick = () => $("recording").click();
  $("recording").onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const mime = file.type
      .replace("audio/x-wav", "audio/wav")
      .replace("audio/x-m4a", "audio/mp4");
    if (
      !/^audio\/(mpeg|mp4|wav|webm|ogg)$/.test(mime) ||
      file.size > 600 * 1024
    ) {
      $("stepError").textContent =
        "Choose an MP3, M4A, WAV, OGG or WebM recording under 600 KiB. The entire diagram must fit in 1 MiB.";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (!modal.open) return;
      $("stepSnippets")
        .querySelector('[aria-label="Narration"]')
        ?.closest("fieldset")
        .remove();
      addSnippet(
        "narration",
        "data:" + mime + ";base64," + reader.result.split(",")[1],
      );
      $("stepError").textContent = "";
    };
    reader.onerror = () =>
      ($("stepError").textContent = "The audio file could not be read.");
    reader.readAsDataURL(file);
  };
  const actionCode = [];
  if (s) {
    for (const snippet of s.snippets)
      addSnippet(snippet.language, snippet.text);
    let depth = 0;
    for (let n = s.first + 1; n < s.last; n++) {
      if (s.snippets.some((b) => n >= b.first && n <= b.last)) continue;
      const line = lines[n - 1];
      const raw = line.replace(/^\s*%% ?/, "").replace(/^    /, "");
      if (!depth && /^(title|description)\s/.test(raw.trim())) continue;
      actionCode.push(raw);
      const code = raw.replace(/"(?:\\.|[^"\\])*"/g, "").split("//")[0];
      depth +=
        (code.match(/\{/g) || []).length - (code.match(/\}/g) || []).length;
    }
  }
  $("actions").value = actionCode.join("\n");
  const ids = Object.keys(latest.scene.nodes);
  const edges = latest.scene.edges.filter(([, , path]) => path);
  // Retain original flow names when an endpoint is inside a folded group.
  const endpoints = new Set(edges.flatMap(([a, b]) => [a, b]));
  const flowIds = [...new Set([...ids, ...endpoints])].filter((id) =>
    endpoints.has(id),
  );
  const select = (key, values) =>
    $(key).replaceChildren(...values.map((v) => new Option(v, v)));
  function destinations() {
    const id = $("from").value;
    select(
      "to",
      flowIds.filter((v) =>
        edges.some(([a, b]) => (a === id && b === v) || (a === v && b === id)),
      ),
    );
    $("insertAction").disabled = $("action").value === "flow" && !$("to").value;
  }
  $("action").onchange = () => {
    const op = $("action").value;
    $("from").hidden = op === "delay" || op === "wait";
    $("to").hidden = op !== "flow";
    select("from", op === "flow" ? flowIds : ids);
    destinations();
  };
  $("from").onchange = destinations;
  if (!edges.length) $("action").value = "highlight";
  $("action").onchange();
  $("waitCount").hidden = true;
  $("join").onchange = () => {
    $("waitCount").hidden = $("join").value !== "count";
  };
  $("insertAction").onclick = () => {
    const op = $("action").value,
      seconds = $("seconds").value + "s";
    const cmd =
      op === "wait"
        ? "wait"
        : op === "delay"
          ? "delay " + seconds
          : op +
            " " +
            $("from").value +
            (op === "flow" ? " -> " + $("to").value : "") +
            " duration " +
            seconds +
            " color " +
            $("actionColor").value;
    const note = $("actionNote").value.trim();
    const detail =
      note && !["delay", "wait"].includes(op)
        ? " description " + JSON.stringify(note)
        : "";
    $("actions").value += ($("actions").value ? "\n" : "") + cmd + detail;
    $("actionNote").value = "";
  };
  $("parallel").onclick = () => {
    const join =
      $("join").value === "count" ? $("waitCount").value : $("join").value;
    const area = $("actions");
    area.value =
      "parallel wait " +
      join +
      " {\n" +
      area.value
        .split("\n")
        .map((l) => "  " + l)
        .join("\n") +
      "\n}";
  };
  $("cancelStep").onclick = () => modal.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const prefix = isNative() ? "" : "%% ";
    const block = ["  step " + JSON.stringify($("stepTitle").value) + " {"];
    if ($("stepText").value)
      block.push("    description " + JSON.stringify($("stepText").value));
    writeSnippets(block);
    block.push(
      ...$("actions")
        .value.split("\n")
        .map((l) => "    " + l),
      "  }",
    );
    if (!tour) {
      block.unshift(
        "",
        "walkthrough " + JSON.stringify($("scenarioName").value) + " {",
      );
      block.push("}");
    }
    const start = s ? s.first - 1 : tour ? tour.last - 1 : lines.length;
    const next = lines.slice(0, start).concat(
      block.map((l) => prefix + l),
      lines.slice(s?.last ?? start),
    );
    try {
      await request(undefined, next.join("\n"));
      changeSource(
        next,
        tour ? wantedScenario : latest.tours.length,
        i ?? tour?.steps.length ?? 0,
      );
      modal.close();
    } catch (err) {
      $("stepError").textContent = err.message;
    }
  };
  modal.showModal();
}
