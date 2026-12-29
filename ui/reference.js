"use strict";

// The table shows short fragments. Copy includes the enclosing diagram and any
// prerequisites, so each row can be pasted into an empty editor.
function referenceRows(examples, mermaid) {
  const rows = [];
  function section(language, topic, wrap = (code) => code) {
    return (name, syntax, usage, source = wrap(syntax), symbol) =>
      rows.push({ language, topic, name, syntax, usage, source, symbol });
  }
  const flow = (code) => "kermode\n" + code;
  const chart = (code) => "flowchart LR\n" + code;
  const shape = section("Kermode", "Shapes", flow);
  for (const [key, label, description] of [
    ["box", "Process", 'A rectangle for a task. You can also write node A "Process".'],
    ["pill", "Start", "A rounded start or end point."],
    ["diamond", "Ready?", "A decision with outgoing branches."],
    ["circle", "A", "A connector or a small event."],
    ["database", "Users", "A cylinder for stored data."],
    ["document", "Report", "A page with a wavy bottom for a file or form."],
    ["hexagon", "Prepare", "A preparation or validation step."],
    ["subroutine", "Calculate", "A reusable process with double side bars."],
  ])
    shape(key[0].toUpperCase() + key.slice(1), key + ' A "' + label + '"', description, undefined, key);

  const arrow = section("Kermode", "Arrows", flow);
  arrow("Solid", "A -> B", "Connect two IDs. Missing nodes become boxes.", undefined, "->");
  arrow("Dashed", "B => A", "Draw a dashed connection, often a reply.", undefined, "=>");
  arrow("Dotted", "A -.-> B", "Show an optional step or a dependency.", undefined, "-.->");
  arrow("Thick", "A ==> B", "Emphasize the main path with a heavier line.", undefined, "==>");
  arrow("Two-way", "A <-> B", "Put a head at each end of one link. A <--> B also works.", undefined, "<->");
  arrow("Label", 'A -> B "Yes"', "Put the label after the destination.");
  arrow("Chain", 'A -> B "Read" => C', "Connect several nodes on one line.");
  arrow("Link color", "links #7044ee", "Set the default color for every arrow.", flow("links #7044ee\nA -> B"));
  if (Object.hasOwn(examples, "Mixed arrows")) {
    const option = section("Kermode · .NET only", "Arrows", flow);
    for (const [key, text] of [
      ["auto", "Use the layout engine’s route."],
      ["straight", "Connect the endpoints directly."],
      ["smooth", "Draw a flowing curve."],
      ["step", "Turn at right angles."],
      ["rounded", "Round the corners of a stepped route."],
    ]) {
      const syntax = "A -> B curve " + key;
      option("Curve · " + key, syntax, text, flow(syntax + "\nplace A 0 0\nplace B 300 130"), key);
    }
    option(
      "Corner radius",
      "curve rounded\nradius 16",
      "Set diagram defaults on separate lines. Radius accepts 0–200. Both options also work on one link.",
      flow("curve rounded\nradius 16\nA -> B\nplace A 0 0\nplace B 300 130"),
    );
    option(
      "Color and width",
      "A -> B color #1676ce width 3",
      "Place options after the label and before the next arrow. Width accepts 0.5–10.",
    );
    for (const pattern of ["solid", "dashed", "dotted"])
      option(
        "Line · " + pattern,
        "A -> B pattern " + pattern,
        "Override the line pattern for this link.",
        undefined,
        pattern,
      );
    for (const head of ["arrow", "open", "diamond", "circle", "none"])
      option(
        "Head · " + head,
        "A -> B head " + head,
        head === "none" ? "Remove the arrowhead." : "Set the marker at the destination.",
        undefined,
        "head " + head,
      );
  }

  const basic = section("Kermode", "Style & layout", flow);
  basic(
    "Flow header",
    "kermode flow",
    "Start with kermode or kermode flow. Write one instruction per line.",
    flow("A -> B"),
  );
  basic(
    "IDs and labels",
    'box api_v2 "Order API"',
    "Start an ID with a letter or underscore. Continue with letters, digits, underscores or hyphens. Quote the visible label.",
  );
  basic("Comment", "// A note", "Ignore the rest of the line.", flow("A -> B // A note"));
  basic(
    "Colors",
    "style A fill #e3efff stroke #1676ce text #193762",
    "Use any of the three six-digit hex colors after declaring the node, or on its declaration.",
    flow("box A\nstyle A fill #e3efff stroke #1676ce text #193762"),
  );
  basic(
    "Component",
    'component task box fill #dff8ee\ntask A "Pack"',
    "Define a reusable shape before its instances.",
  );
  basic("Direction", "layout right", "Choose down (default), up, left or right.", flow("layout right\nA -> B"));
  basic(
    "Grid",
    "layout grid 3",
    "Arrange nodes in order of appearance in 1–500 columns.",
    flow("layout grid 3\nA -> B -> C -> D"),
  );
  basic("Spacing", "gap 80", "Set automatic spacing to 10–1000 SVG units.", flow("gap 80\nA -> B"));
  basic(
    "Position",
    "place A 120 80",
    "Pin a declared node by its center. X increases right, Y down. Drag in Preview to update.",
    flow("A -> B\nplace A 120 80\nplace B 380 80"),
  );
  basic(
    "File link",
    'click A "Guide.md"',
    "Link a node to a file. In Files, click for a note or double-click for a nested diagram.",
    flow('A -> B\nclick A "Guide.md"'),
  );

  const containers = section("Kermode", "Groups & layers", flow);
  const grouped = examples["Groups and layers"];
  containers(
    "Group",
    'group identity "Identity" {\n  box auth "Auth service"\n}',
    "Draw a labeled boundary. Nest groups and drag a header to move its contents.",
  );
  containers(
    "Layer",
    'layer web "Presentation" {\n  pill ui "Sign in"\n}',
    "Use top-level bands. Choose layout down for rows or layout right for columns.",
    grouped,
  );
  for (const [name, code, description] of [
    [
      "Fold",
      "collapse identity",
      "Keep external arrows and fold internal detail. Click the triangle to expand.",
    ],
    ["Visibility", "hide storage", "Hide a container and its links. Restore it in the Groups and layers menu."],
    [
      "Style",
      "style identity fill #fff5dd stroke #d79b28 text #724610",
      "Set boundary, title and background colors.",
    ],
    [
      "Position",
      "place web 300 70",
      "Set the container’s anchor. Pinned children keep their own absolute coordinates.",
    ],
  ])
    containers(name, code, description, grouped + "\n" + code);
  containers(
    "Walkthrough",
    "highlight identity\nzoom storage",
    "Use group and layer IDs in steps. hide and show change visibility during playback.",
    grouped +
      '\nwalkthrough "Login" {\n  step "Overview" {\n    hide storage\n    highlight identity\n    show storage\n    zoom storage\n  }\n}',
  );
  const modes = section("Kermode", "Charts & messages");
  modes(
    "Sequence",
    'kermode sequence\nactor A "Client"\nA -> B "Request"\nB => A "Reply"',
    "Name participants with actor. Messages need a quoted label.",
  );
  for (const name of ["Pie", "Bar", "Line", "Timeline"]) {
    const code = examples[name];
    modes(
      name,
      code.split("\n").slice(0, 3).join("\n"),
      name === "Timeline"
        ? "Pair a quoted date with a quoted event."
        : "Use an optional title before the labeled values." +
            (name === "Pie" ? " Values must be positive." : ""),
      code,
    );
  }

  const tour = (body) =>
    flow('A -> B\nwalkthrough "Login" {\n  step "Send" {\n    ' + body.replaceAll("\n", "\n    ") + "\n  }\n}");
  const actions = section("Kermode & Mermaid", "Walkthroughs", tour);
  actions(
    "Scenario",
    'walkthrough "Login" {\n  step "Send" { flow A -> B }\n}',
    "Append a named scenario after the flowchart. Use one block per outcome.",
    tour("flow A -> B"),
  );
  actions(
    "Mermaid prefix",
    '%% walkthrough "Login" {\n%%   step 1 { pulse A }\n%% }',
    "In Mermaid, prefix every walkthrough line with %% including fences and closing braces.",
    chart('A --> B\n%% walkthrough "Login" {\n%%   step 1 { pulse A }\n%% }'),
  );
  actions(
    "Step title",
    'step 1 {\n  title "Send"\n  pulse A\n}',
    "Use a numbered step with a title or a quoted step name.",
    flow('A -> B\nwalkthrough "Login" {\nstep 1 {\ntitle "Send"\npulse A\n}\n}'),
  );
  actions(
    "Explanation",
    'description "Send the form."',
    "Explain a step or branch.",
    tour('description "Send the form."\nflow A -> B'),
  );
  for (const [code, description] of [
    ["flow A -> B", "Follow an existing link in either direction."],
    ["highlight A", "Emphasize one node."],
    ["pulse A", "Pulse the node outline."],
    ["zoom A", "Focus the camera on a node."],
    ["hide A", "Hide a node until shown."],
    ["show A", "Reveal a hidden node."],
    ["delay 500ms", "Pause for a fixed time. Also accepts wait 500ms."],
    ["wait", "Pause interactive playback until Play."],
  ])
    actions(
      code[0].toUpperCase() + code.split(" ")[0].slice(1),
      code,
      description,
      tour(code === "show A" ? "hide A\nshow A" : code.startsWith("wait") ? "pulse A\nwait\npulse B" : code),
    );
  actions(
    "Timing and color",
    "pulse A duration 2s delay 500ms color #7044ee",
    "Use ms or s. Set duration and color in a step or branch for defaults, or on one action.",
  );
  actions(
    "Parallel",
    "parallel wait all {\n  pulse A\n  pulse B\n}",
    "Start together. Join after all (default), any, none or a number of completions.",
  );
  actions(
    "Branch",
    'branch "Audit" {\n  pulse A\n  pulse B\n}',
    "Run actions sequentially inside a parallel group.",
    tour('parallel wait any {\nbranch "Audit" {\npulse A\npulse B\n}\nflow A -> B\n}'),
  );
  actions(
    "Background",
    "background { pulse A }",
    "Continue without waiting for this group.",
    tour("background { pulse A }\npulse B"),
  );
  actions("Repeat", "repeat 3 { pulse B }", "Use repeat or loop for 1–100 passes.");

  const scene = section("Kermode & Mermaid", "Step details", (code) => tour(code + "\npulse A"));
  scene(
    "Code",
    "```js\nconst ok = true;\n```",
    "Put a fenced snippet directly in a step. Change js to your language.",
  );
  scene("Logs", "```log\n200 OK\n```", "Show literal output in the Logs tab.");
  scene(
    "Scene",
    '```scene\n{"status":"ok"}\n```',
    "Use one JSON object per step. Combine the fields below in this fence.",
  );
  for (const [name, json, usage] of [
    [
      "Network",
      '{"request":{"method":"GET"},"response":{"status":200},"payload":"ok"}',
      "Inspect requests, responses and payloads.",
    ],
    [
      "State",
      '{"traceId":"id-1","variables":{"tries":1}}',
      "Carry values through later steps. Use null to remove a variable.",
    ],
    ["Queue", '{"queue":{"Jobs":["id-1"]}}', "Replace a named queue with an array of messages."],
    [
      "Database",
      '{"database":{"Orders":{"42":{"paid":true}}}}',
      "Set rows by table and ID. A null record deletes a row.",
    ],
    [
      "Breakpoint",
      '{"breakpoint":true,"lines":[1,2]}',
      "Pause on entry and highlight numbered code lines in order.",
    ],
    ["Choices", '{"choices":{"Retry":"Login"}}', "Map buttons to existing walkthrough names."],
  ])
    scene(
      name,
      json,
      usage,
      tour(
        (name === "Breakpoint" ? "```log\nStart\nDone\n```\n" : "") + "```scene\n" + json + "\n```\npulse A",
      ),
    );
  scene(
    "Narration",
    "```narration",
    "Copy the starter step, then choose + Audio to add a recording. Enable Sound for playback.",
    tour('description "Attach a recording with + Audio."\npulse A'),
  );

  const mShape = section("Mermaid", "Shapes", chart);
  for (const [key, name, short] of [
    ["rect", "Rectangle", "A[Task]"],
    ["rounded", "Rounded rectangle", "A(Task)"],
    ["stadium", "Pill", "A([Start])"],
    ["fr-rect", "Subroutine", "A[[Task]]"],
    ["cyl", "Database", "A[(Data)]"],
    ["circle", "Circle", "A((Item))"],
    ["dbl-circ", "Double circle", "A(((End)))"],
    ["diam", "Diamond", "A{Ready?}"],
    ["hex", "Hexagon", "A{{Prepare}}"],
    ["odd", "Asymmetric", "A>Item]"],
    ["lean-r", "Parallelogram", "A[/Input/]"],
    ["lean-l", "Reverse parallelogram", "A[\\Output\\]"],
    ["trap-b", "Trapezoid", "A[/Task\\]"],
    ["trap-t", "Inverted trapezoid", "A[\\Task/]"],
    ["ellipse", "Ellipse", "A(-Item-)"],
    ["notch-rect", "Card"],
    ["lin-rect", "Lined process"],
    ["sm-circ", "Start"],
    ["fr-circ", "Stop"],
    ["fork", "Fork or join"],
    ["hourglass", "Collate"],
    ["brace", "Left brace"],
    ["brace-r", "Right brace"],
    ["braces", "Paired braces"],
    ["bolt", "Lightning bolt"],
    ["doc", "Document"],
    ["delay", "Delay"],
    ["h-cyl", "Horizontal cylinder"],
    ["lin-cyl", "Disk"],
    ["curv-trap", "Display"],
    ["div-rect", "Divided process"],
    ["tri", "Triangle"],
    ["win-pane", "Internal storage"],
    ["f-circ", "Junction"],
    ["notch-pent", "Loop limit"],
    ["flip-tri", "Inverted triangle"],
    ["sl-rect", "Manual input"],
    ["docs", "Stacked documents"],
    ["st-rect", "Stacked processes"],
    ["bow-rect", "Stored data"],
    ["cross-circ", "Crossed circle"],
    ["tag-doc", "Tagged document"],
    ["tag-rect", "Tagged process"],
    ["flag", "Paper tape"],
    ["lin-doc", "Lined document"],
    ["datastore", "Data store"],
    ["folder", "Folder"],
    ["bucket", "Bucket"],
    ["console", "Console"],
    ["browser", "Browser"],
    ["person", "Person"],
    ["bang", "Bang"],
    ["cloud", "Cloud"],
    ["text", "Text"],
    ["choice", "Choice"],
    ["anchor", "Anchor"],
  ]) {
    const symbol = [
      "sm-circ",
      "fr-circ",
      "fork",
      "f-circ",
      "choice",
      "anchor",
      "bolt",
      "hourglass",
      "cross-circ",
    ].includes(key);
    const code = short || "A@{ shape: " + key + (symbol ? "" : ', label: "Item"') + " }";
    mShape(
      name,
      code,
      key === "ellipse"
        ? "Enclose text between (- and -)."
        : short
          ? "Also A@{ shape: " + key + " }"
          : symbol
            ? "Use as a symbol in a flowchart."
            : "Change Item to your label.",
      undefined,
      key,
    );
  }

  const mArrow = section("Mermaid", "Arrows", chart);
  for (const [key, meaning] of [
    ["-->", "Solid arrow"],
    ["---", "Plain line"],
    ["-.->", "Dotted arrow"],
    ["-.-", "Dotted line"],
    ["==>", "Thick arrow"],
    ["===", "Thick line"],
    ["~~~", "Invisible link"],
    ["--o", "Circle end"],
    ["--x", "Cross end"],
    ["<-->", "Two-way arrow"],
    ["o--o", "Circle ends"],
    ["x--x", "Cross ends"],
    ["<-.->", "Two-way dotted"],
    ["<==>", "Two-way thick"],
    ["-.-o", "Dotted circle end"],
    ["-.-x", "Dotted cross end"],
    ["o-.-o", "Dotted circle ends"],
    ["x-.-x", "Dotted cross ends"],
    ["==o", "Thick circle end"],
    ["==x", "Thick cross end"],
    ["o==o", "Thick circle ends"],
    ["x==x", "Thick cross ends"],
  ])
    mArrow(
      meaning,
      "A " + key + " B",
      key === "~~~" ? "Affect layout without drawing a line." : "Connect two flowchart nodes.",
      undefined,
      key,
    );
  mArrow("Edge label", "A -->|Yes| B", "Place text between pipes after the arrow.");
  mArrow("Link span", "A ---> B", "Add dashes to request a longer link.");
  mArrow("Fan out", "A --> B & C", "Connect one node to multiple destinations.");
  mArrow(
    "Link style",
    "linkStyle 0 interpolate basis stroke:#1676ce,stroke-width:3px",
    "Count links from zero. Use linear, basis, step or rounded. Remove %% @place first.",
    chart("A --> B\nlinkStyle 0 interpolate basis stroke:#1676ce,stroke-width:3px"),
  );
  const mStyle = section("Mermaid", "Style & layout", chart);
  mStyle("Direction", "flowchart LR", "Use flowchart or graph with TD, TB, BT, LR or RL.", chart("A --> B"));
  mStyle(
    "File link",
    'click A "Guide.md"',
    "In Files, click for a note or double-click for a nested diagram.",
    chart('A --> B\nclick A "Guide.md"'),
  );
  mStyle("Group", "subgraph Store\n  A --> B\nend", "Group related nodes between subgraph and end.");
  mStyle(
    "Colors",
    "style A fill:#e3efff,stroke:#1676ce,color:#193762",
    "Set fill, border and text color.",
    chart("A --> B\nstyle A fill:#e3efff,stroke:#1676ce,color:#193762"),
  );
  mStyle(
    "Classes",
    "classDef ok fill:#dff8ee\nclass A,B ok",
    "Apply a named style to several IDs.",
    chart("A --> B\nclassDef ok fill:#dff8ee\nclass A,B ok"),
  );
  mStyle(
    "Position",
    "%% @place A 120 80",
    "Kermode extension for simple Mermaid flows. Other readers see a comment.",
    chart("A --> B\n%% @place A 120 80\n%% @place B 380 80"),
  );
  mStyle("Comment", "%% A note", "Start a comment on its own line.", chart("%% A note\nA --> B"));

  const message = section("Mermaid", "Sequence arrows", (code) => "sequenceDiagram\n" + code);
  for (const [name, solid, dashed] of [
    ["Message", "->>", "-->>"],
    ["Bidirectional", "<<->>", "<<-->>"],
    ["Open line", "->", "-->"],
    ["Cross", "-x", "--x"],
    ["Async", "-)", "--)"],
    ["Upper half", "-|\\", "--|\\"],
    ["Lower half", "-|/", "--|/"],
    ["Upper stick", "-\\\\", "--\\\\"],
    ["Lower stick", "-//", "--//"],
    ["Reverse upper", "/|-", "/|--"],
    ["Reverse lower", "\\|-", "\\|--"],
    ["Reverse upper stick", "//-", "//--"],
    ["Reverse lower stick", "\\\\-", "\\\\--"],
  ])
    message(
      name,
      "A" + solid + "B: Send\nB" + dashed + "A: Reply",
      "In sequenceDiagram, use the first form for solid and the second for dashed.",
    );
  const purpose = {
    Flowchart: "Connect steps and branch on decisions.",
    Agentflow: "Map the stages of an agent workflow.",
    Architecture: "Group services and show their connections.",
    Block: "Arrange blocks in a grid.",
    C4: "Show people and the systems they interact with.",
    "C4 beta": "Describe containers inside a software system.",
    Class: "Show types, members and relationships.",
    Cynefin: "Classify situations by how predictable they are.",
    "Entity relationship": "Show database entities and their cardinalities.",
    "Event modeling": "Map screens, commands and events in time.",
    Gantt: "Schedule tasks and dependencies.",
    "Git graph": "Trace commits, branches and merges.",
    Info: "Show information about the diagram engine.",
    Ishikawa: "Group potential causes of a problem.",
    JSON: "Display structured JSON data.",
    Kanban: "Organize work into columns.",
    Mindmap: "Branch out from a central idea.",
    Packet: "Map a packet’s fields to bit ranges.",
    Pie: "Compare proportions of a whole.",
    Quadrant: "Position items on two axes.",
    Radar: "Compare several measures on radial axes.",
    Railroad: "Draw a grammar with paths and alternatives.",
    "Railroad ABNF": "Visualize an ABNF grammar.",
    "Railroad EBNF": "Visualize an EBNF grammar.",
    "Railroad PEG": "Visualize a parsing expression grammar.",
    Requirement: "Trace requirements to the elements that satisfy them.",
    Sankey: "Size flows according to their values.",
    Sequence: "Show messages between participants over time.",
    State: "Show states and the transitions between them.",
    Swimlane: "Group process steps by who performs them.",
    Timeline: "List events in chronological order.",
    Treemap: "Compare nested values using area.",
    "Tree view": "Draw a hierarchy of files and folders.",
    "Use case": "Connect actors to the actions they can perform.",
    "User journey": "Score a user’s experience across tasks.",
    Venn: "Show how sets overlap.",
    Wardley: "Plot dependencies by visibility and evolution.",
    "XY chart": "Plot bar or line series on two axes.",
    YAML: "Display structured YAML data.",
    ZenUML: "Write interactions with nested method calls.",
  };
  const diagram = section("Mermaid", "Diagram types");
  for (const [name, source] of Object.entries(mermaid)) {
    if (name === "Login walkthrough") continue;
    const [header] = source.split("\n");
    diagram(name, header, purpose[name] || "Copy a working diagram with this header.", source);
  }
  return rows;
}

// Render the shape samples in two batches using the same local engine as the editor.
async function showShapes(language, items) {
  const source = [
    language === "Kermode" ? "kermode" : "flowchart LR",
    ...items.map(({ syntax }, i) => syntax.replace(/\bA\b/, "sample" + i)),
  ].join("\n");
  const res = await fetch("/render", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ source, theme: "bloom" }),
  });
  if (!res.ok) throw Error(await res.text());
  const drawing = passiveSvg((await res.json()).svg);
  drawing.setAttribute("aria-hidden", "true");
  drawing.style.cssText = "position:fixed;visibility:hidden;width:1px;height:1px;top:0;left:0";
  document.body.append(drawing);
  try {
    for (const [i, item] of items.entries()) {
      const g = drawing.querySelector('g[data-id="sample' + i + '"]');
      if (!g) continue;
      if (item.symbol !== "text") g.querySelectorAll("text").forEach((t) => t.remove());
      g.removeAttribute("transform");
      const { x, y, width, height } = g.getBBox();
      const icon = document.createElementNS(drawing.namespaceURI, "svg");
      icon.setAttribute("viewBox", [x - 3, y - 3, width + 6, height + 6].join(" "));
      icon.setAttribute("text-anchor", "middle");
      icon.setAttribute("aria-hidden", "true");
      icon.append(g);
      item.slot.prepend(icon);
    }
  } finally {
    drawing.remove();
  }
}

function arrowSymbol(key) {
  const routes = {
    auto: "M3 21L17 21L31 5H45",
    step: "M3 21H24V5H45",
    smooth: "M3 21C29 21 19 5 45 5",
    rounded: "M3 21H17Q24 21 24 14V12Q24 5 31 5H45",
  };
  const marks = {
    arrow: "M-7 -4L0 0L-7 4Z",
    open: "M-6 -5L0 0L-6 5",
    circle: "M-8 0a4 4 0 1 0 8 0a4 4 0 1 0 -8 0",
    diamond: "M-10 0L-5 -4L0 0L-5 4Z",
    cross: "M-7 -4L0 4M-7 4L0 -4",
  };
  const marker = (type, x, y, angle) => {
    if (!marks[type]) return "";
    const fill = ["open", "cross"].includes(type) ? "none" : "currentColor";
    return `<path d="${marks[type]}" fill="${fill}" transform="translate(${x} ${y}) rotate(${angle})"/>`;
  };
  const ends = { o: "circle", x: "cross", "<": "arrow", ">": "arrow" };
  const start = ends[key[0]];
  const end = key.startsWith("head ")
    ? key.slice(5)
    : ["---", "-.-", "==="].includes(key)
      ? "none"
      : routes[key]
        ? "arrow"
        : ends[key.at(-1)] || "arrow";
  const dash =
    key.includes(".") || key === "dotted" ? "2 4" : key === "=>" || key === "dashed" ? "6 4" : "none";
  const width = key.includes("==") ? 4 : 2;
  const route = routes[key];
  return `<svg aria-hidden="true" viewBox="0 0 48 26" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" fill="none">
    <path d="${route || "M3 13H45"}" stroke-width="${width}" stroke-dasharray="${dash}"/>
    ${marker(start, 3, 13, 180)}${marker(end, 45, route ? 5 : 13, 0)}
    </svg>`;
}

function exampleCopyButton(language, name, source) {
  const copy = document.createElement("button");
  copy.textContent = "Copy";
  copy.title = "Copy full example";
  copy.setAttribute("aria-label", "Copy " + language + " " + name + " example");
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(source);
      copy.textContent = "Copied";
      $("#copyStatus").textContent = name + " example copied";
      setTimeout(() => (copy.textContent = "Copy"), 1500);
    } catch {
      const field = $("#copyText");
      field.value = source;
      $("#manualCopy").showModal();
      field.select();
    }
  };
  return copy;
}

function setupReference(examples, mermaid) {
  const table = $("#reference table"),
    lookup = $("#lookup"),
    topic = $("#topic");
  const dotnet = Object.hasOwn(examples, "Mixed arrows");
  $("#buildNote").textContent = dotnet ? ".NET 8 edition" : "Rust edition · Additional arrow options in .NET 8";
  const sections = new Map(),
    topics = new Set(),
    shapes = new Map();
  const rows = referenceRows(examples, mermaid);
  for (const row of rows) {
    const { language, name, syntax, usage, symbol, source } = row;
    const group = language + " · " + row.topic;
    if (!sections.has(group)) {
      const section = table.createTBody();
      const title = document.createElement("th");
      title.colSpan = 4;
      title.scope = "rowgroup";
      title.textContent = group;
      section.insertRow().append(title);
      sections.set(group, section);
    }
    if (!topics.has(row.topic)) {
      topic.add(new Option(row.topic, row.topic));
      topics.add(row.topic);
    }
    const tr = sections.get(group).insertRow();
    const label = document.createElement("th"),
      slot = document.createElement("div");
    label.scope = "row";
    slot.textContent = name;
    label.append(slot);
    tr.append(label);
    if (row.topic === "Shapes") {
      if (!shapes.has(language)) shapes.set(language, []);
      shapes.get(language).push({ slot, symbol, syntax });
    } else if (symbol && symbol !== "~~~") slot.insertAdjacentHTML("afterbegin", arrowSymbol(symbol));
    const code = document.createElement("code");
    code.textContent = syntax;
    tr.insertCell().append(code);
    tr.insertCell().textContent = usage;
    tr.insertCell().append(exampleCopyButton(language, name, source));
    row.tr = tr;
    row.search = [group, name, syntax, usage, row.topic === "Sequence arrows" ? "sequenceDiagram" : ""]
      .join(" ")
      .toLowerCase();
  }
  for (const [language, items] of shapes)
    showShapes(language, items).catch((error) => console.warn("Shape preview unavailable", error));

  function filter() {
    const terms = lookup.value.trim().toLowerCase().split(/\s+/);
    let count = 0;
    for (const row of rows) {
      const match =
        (!topic.value ||
          topic.value === row.topic ||
          (topic.value === "Arrows" && row.topic === "Sequence arrows")) &&
        terms.every((t) => row.search.includes(t));
      row.tr.hidden = !match;
      if (match) count++;
    }
    for (const body of sections.values())
      body.hidden = !body.querySelector("tr:not(:first-child):not([hidden])");
    $("#matches").textContent = count + " of " + rows.length + " entries";
    $("#noMatch").hidden = count > 0;
    table.hidden = count === 0;
    $("#clearLookup").disabled = !lookup.value && !topic.value;
    const bounds = $("#reference").getBoundingClientRect();
    if (bounds.top < 0) $("#reference").scrollIntoView({ block: "start" });
  }
  lookup.oninput = topic.onchange = filter;
  $("#clearLookup").onclick = () => {
    topic.value = lookup.value = "";
    filter();
    lookup.focus();
  };
  filter();
}
