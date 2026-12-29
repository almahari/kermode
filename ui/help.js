"use strict";
const $ = (q) => document.querySelector(q);
const lessons = [
  [
    "start",
    "Connect nodes",
    "Connect your first nodes",
    "Type kermode on the first line. An arrow connects two names and creates the boxes for you. Edit the code below to see it change.",
    "Add -> Deliver after Ship, then change right to down.",
    {
      "First flow": "kermode\nlayout right\n\nPlan -> Build -> Ship",
      Decision:
        'kermode flow\ndiamond review "Ready?"\nreview -> Ship "Yes"\nreview -> Revise "No"',
      "Return path":
        'kermode\nlayout right\nApp -> API "Request"\nAPI => App "Reply"',
    },
    {
      "How do I name a node?":
        'Use a short ID with letters, digits, underscores or hyphens. Begin with a letter or underscore. Put the visible label in double quotes, as in box api "Order service". Links use the ID. Write // before a comment.',
      "What gets saved?":
        "This practice area is temporary. Open in editor copies the example into a draft. In Files, choose a folder and use Save as to keep a copy on the server.",
      "How do I open a saved diagram?":
        "Choose Files, expand a folder or search, then select a diagram to preview it in a tab. Choose Edit to work in Code. A purple dot marks unsaved edits. Use Save or Ctrl+S (⌘S on Mac), then choose Files to see the saved result. If the file changed elsewhere, save a copy or reload it.",
      "Can I open related files together?":
        'Select files in the tree or follow a file link in a preview. Files keeps the current tab open and reuses a tab for each path. In Markdown, try [Login](flows/login.kmd) or [[Docs/Setup|Setup]]. In a Kermode or Mermaid flowchart, add click A "Guide.md" to link node A to a document.',
      "How do I explore a workspace?":
        "Use the project menu to switch folders. Press ⌘⇧F or Ctrl+Shift+F to search saved text. Knowledge graph shows linked notes and diagrams. Choose Split view for a second preview, or Table of contents to jump to a heading.",
      "How do I open a nested diagram?":
        'After declaring a service, add click Auth "Services/Auth.kmd". In Files, double-click the underlined service to explore it. Use the back arrow to return.',
      "How do I manage saved files?":
        "Open the file’s ••• menu to rename, move, duplicate or delete it. You can also drag it onto a folder or breadcrumb. Moving a file leaves links in other documents unchanged.",
      "How do I undo edits or read an outside change?":
        "In Code, open the arrow beside Save. Revert to saved restores the source last opened or saved. Reload from disk gets the current file. For a local import, reselect the file. Both actions support Undo.",
      "Where are my files?":
        "The server uses a diagrams folder under its launch directory. Start it with kermode serve --diagrams-dir PATH to choose another folder. Use New folder in Files to create subfolders.",
      "How do I navigate a large diagram?":
        "Use + for a separate local tab. Open Tools to format, fold blocks, insert snippets or rename nodes. Ctrl+Space suggests commands. Search an ID to highlight it in Preview, or click a node or arrow to jump to its source.",
      "Can I start with an existing system?":
        "In the editor, open Import and choose a format. Try an example, then select local files or paste your own text. Generate source checks the diagram with the local renderer. Review the output before opening it in a new tab.",
    },
  ],
  [
    "shapes",
    "Shapes & colors",
    "Give each node a role",
    "Use a pill for a start or finish, a diamond for a question and a database for records. Components let you reuse a shape and its colors.",
    "Change the component’s fill to #fff3d8. Both tasks update together.",
    {
      Components:
        'kermode\ncomponent task box fill #dff8ee\npill start "New order"\ntask pack "Pack"\ntask ship "Ship"\nstart -> pack -> ship',
      Colors:
        'kermode\nlayout right\nlinks #7050ee\ncircle ui "App"\ndatabase db "Orders"\nui -> db\nstyle db fill #fff3d8 stroke #dd9525 text #783d00',
      "Shapes and arrows": "@Shapes and arrows",
      "Mixed arrows": "@Mixed arrows",
      "Mermaid arrows":
        "flowchart LR\n  Auth --> DB\n  Auth --> Token\n  Auth --> Audit\n  linkStyle 0 interpolate basis stroke:#1676ce,stroke-width:3px\n  linkStyle 2 interpolate rounded stroke:#7856ce,stroke-dasharray:6 5",
    },
    {
      "Which shape and arrow should I use?":
        "Use document for a file, hexagon for preparation and subroutine for a reusable process. Try -.-> for a dotted line, ==> for a thick arrow and <-> for two-way communication. In a walkthrough, write flow A -> B or flow B -> A to choose the direction.",
      "Style shortcuts":
        "Use fill, stroke and text with six-digit hex colors. The Style tab can write these settings for you. The theme menu changes the diagram palette.",
      "How do I style one arrow?":
        'In the .NET app, open Style → Arrows and pick a connection. Try A -> B "Read" curve rounded radius 16 color #1676ce width 3 pattern dashed head open. Options apply to one link in a chain. Both apps support -> for solid arrows, => for dashed arrows and links #1676ce for the default color.',
      "How do Mermaid arrows work?":
        "Mermaid numbers connections from zero. Try the Mermaid arrows example and change linkStyle 2 to linkStyle 1. This uses automatic layout and requires removing any %% @place lines.",
    },
  ],
  [
    "layout",
    "Layouts",
    "Move the pieces",
    "Choose a direction, arrange a grid or set the center of each node with place. Coordinates increase to the right and down.",
    "Move Publish by editing its Y coordinate. Leave space for the arrow.",
    {
      Placement: "@Placement",
      Grid: "@Grid",
      Automatic: "@Quick start",
      "Groups and layers": "@Groups and layers",
    },
    {
      "Drag shapes in the editor":
        "Open the example in the editor and drag a shape in Preview. Its position is saved in Code, including in simple Mermaid flows. Click a shape to find its code or double-click to edit its label. Choose Style → Reset position to keep its colors and restore automatic layout.",
      "Align shapes":
        "Dashed guides line up centers. Turn on Snap for a 20-unit grid. Hold Shift for horizontal or vertical movement, or Alt (Option on Mac) to move freely. Press Escape to cancel. Leave room for arrows to bend around other shapes.",
      "Group related shapes":
        'In Groups and layers, Identity sits inside Application. Open a group with group identity "Identity" { and close it with } on its own line. Drag the header to move the group. Use the triangle to fold it or the Groups and layers menu to hide and restore it.',
      "Arrange layers":
        'Use layer web "Presentation" { for a top-level band. Choose layout down for rows or layout right for columns. Style a band with style web fill #eff6ff. In a walkthrough, try highlight identity or zoom web.',
      "Layout options":
        "layout down, up, left or right chooses a direction. layout grid 3 makes three columns. gap 80 changes spacing. A place instruction overrides the position of one node. In the .NET app, try curve rounded to soften bends.",
    },
  ],
  [
    "charts",
    "Charts & Mermaid",
    "Choose a diagram language",
    "Kermode supports flows, sequence diagrams, pie, bar, line and timeline charts. Use Mermaid for more diagram families. The editor detects the header.",
    "Change a chart value, or try a Mermaid mind map and add a child using indentation.",
    {
      Bar: "@Bar",
      Pie: "@Pie",
      Line: "@Line",
      Timeline: "@Timeline",
      Sequence: "@Sequence",
      "Mermaid mind map": "$Mindmap",
      "Mermaid class": "$Class",
    },
    {
      "Which file do I need?":
        "Use .kmd for Kermode or .mmd for Mermaid. The first meaningful line selects the parser. Templates offers both languages. Open the source without Markdown fences.",
    },
  ],
  [
    "walkthrough",
    "Walkthroughs",
    "Explain one step at a time",
    "Start with a flowchart. Each walkthrough is a named scenario. Each step has a title, an explanation and actions that play in order. Press play below.",
    "Choose Login and switch between code and Logs at each step. Compare the final response in Successful login with the one in Invalid password.",
    {
      "First animation":
        'kermode\nlayout right\nUI -> Auth\n\nwalkthrough "Sign in" {\n  step "Submit" {\n    description "Send the login form."\n    flow UI -> Auth duration 2s\n  }\n  step "Check" {\n    pulse Auth duration 1s\n  }\n  step "Respond" {\n    flow Auth -> UI\n  }\n}',
      Login: "@Login walkthrough",
      "Order replay": "@Order replay",
      "Mermaid login": "$Login walkthrough",
    },
    {
      "How do I use the visual editor?":
        "Choose Walkthrough → Create walkthrough. Enter a title and explanation, choose an action and node, then click Insert. Add actions in order or use Run together. Save the step. Drag steps to reorder them. Select a step or a timeline bar to seek.",
      "How do I see all the steps?":
        "Select All steps beside the step counter to pause playback. Use the scenario menu in the header to switch to another scenario and start at its first step. Each step lists its branches, code and logs. Select a choice to follow its destination scenario. Hide code & logs keeps the branches visible. Select a step title to jump to its start, or press Escape to keep your place.",
      "Can I see the whole diagram without playback?":
        "In Preview, choose Hide animation to pause the walkthrough and use the static diagram with zoom and pan. Show animation brings the player back. If the walkthrough has an error, the base diagram can still be viewed while you fix the code.",
      "How do I add code or logs?":
        "Edit a step, select + Code or + Logs, paste your text and save. In source, start a line with ```sql or ```log and end the block with ``` on its own line. Put these blocks directly inside the step. The player shows the text without running it. Remove secrets before sharing. Choose HTML to keep long snippets in full.",
      "How do I simulate a failure?":
        "Try Order replay. Inspect Request and press Play. Continue past the breakpoint, choose Timeout, then Retry and Recovered. Select + Scene when editing a step to add JSON state. Each choices entry points to an existing scenario. Use + Audio for a short local recording and enable Sound in playback. Export HTML to keep the interactive choices.",
      "Actions and timing":
        "flow A -> B follows an existing connection in either direction. highlight, pulse, show, hide and zoom target one node. Add duration 2s, delay 500ms or color #7044ed. A standalone wait pauses interactive playback until you press play. Use delay 1s for a timed pause.",
      "Mermaid compatibility":
        "Use a Mermaid flowchart and prefix every walkthrough line with %% so other Mermaid tools treat it as a comment. Kermode flows can use the blocks directly. Keep diagram code before the walkthroughs.",
    },
  ],
  [
    "parallel",
    "Parallel flows",
    "Run multiple paths at once",
    "A parallel group starts its children together. A branch groups several actions in sequence. The wait rule controls when the next action starts.",
    "Switch wait all to wait any. Watch the reply start while the longer branch is still running.",
    {
      "Two branches":
        'kermode\nlayout right\nUI -> Auth\nAuth -> Session\nAuth -> Audit\n\nwalkthrough "Sign in" {\n  step "Prepare" {\n    parallel wait all {\n      branch "Session" {\n        flow Auth -> Session\n        flow Session -> Auth\n      }\n      branch "Log" {\n        flow Auth -> Audit duration 1s\n      }\n    }\n  }\n  step "Reply" {\n    flow Auth -> UI duration 3s\n  }\n}',
      Retries:
        'kermode\nlayout right\nApp -> Service\nwalkthrough "Retry" {\n  step "Try twice" {\n    repeat 2 {\n      flow App -> Service\n      delay 500ms\n    }\n  }\n  step "Done" {\n    highlight Service\n  }\n}',
    },
    {
      "Wait rules":
        "wait all waits for every branch. wait any continues after the first finishes. wait 2 waits for two. wait none continues immediately. Unfinished branches remain active. The timeline includes trailing work.",
      "Loops and background tasks":
        "Use repeat 3 { … } for three passes and background { … } for a sequence that does not hold up the next action. Put each action on its own line. Use another scenario for an alternate outcome.",
    },
  ],
  [
    "share",
    "Export & share",
    "Give someone a walkthrough",
    "Use Export → HTML for an offline file with scenarios, explanations and playback controls. Choose a scenario before exporting a movie or a PDF.",
    "Open the example in the editor and export an interactive HTML file. Open that file in your browser to play it offline.",
    { Login: "@Login walkthrough" },
    {
      "Which format should I choose?":
        "Animated SVG plays the selected sequence automatically. GIF loops. MP4 needs a local FFmpeg with libx264. PDF makes a page per step. Current step PNG and JPG capture the step midpoint. Standard SVG, PNG and JPG keep the static diagram. Source export preserves the code.",
      "Can I use the terminal?":
        'kermode example --syntax kermode "Login walkthrough"\nkermode render login.kmd -o demo.html\nkermode render login.kmd --animated -o demo.svg\nkermode render login.kmd --step 2 -o lookup.png',
    },
  ],
];
let index = 0,
  original = "",
  player,
  id = 0,
  timer,
  examples,
  mermaid;
let completed = new Set();
try {
  completed = new Set(JSON.parse(localStorage.getItem("lessons") || "[]"));
} catch {}
async function render(version) {
  try {
    const response = await fetch("/render", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ source: $("textarea").value, theme: "bloom" }),
    });
    if (!response.ok) throw Error(await response.text());
    const data = await response.json();
    if (version !== id) return;
    const motion = data.tours.length > 0;
    $("#issue").hidden = true;
    $("#live").hidden = !motion;
    $("#still").hidden = motion;
    $(".demo").classList.toggle("motion", motion);
    player?.pause();
    if (motion) player = createPlayer($("#live"), data);
    else
      $("#still img").src =
        "data:image/svg+xml;charset=utf-8," + encodeURIComponent(data.svg);
  } catch (e) {
    if (version === id) {
      $("#issue").textContent = e.message;
      $("#issue").hidden = false;
    }
  }
}
function update() {
  const v = ++id;
  clearTimeout(timer);
  $("#language").textContent = $("textarea")
    .value.trimStart()
    .startsWith("kermode")
    ? "Kermode"
    : "Mermaid";
  timer = setTimeout(() => render(v), 130);
}
function setupMarkdownGuide() {
  const features = [
    [
      "Headings",
      "Use one to six # marks for heading levels. Choose Paragraph to remove a heading.",
      "# Project guide\n\n## Getting started",
    ],
    [
      "Text formatting",
      "Select text and choose bold, italic, strikethrough or inline code. Use Ctrl or ⌘ with B or I.",
      "**Bold** and *italic* with ~~removed text~~ and `inline code`.",
    ],
    [
      "Lists",
      "Select several lines and choose a bulleted or numbered list. Indent a child item with spaces.",
      "1. Install\n2. Configure\n   - Set the port\n   - Choose a folder",
    ],
    [
      "Task lists",
      "Use Tasks on one or more lines. Type x inside the brackets to mark a task complete.",
      "- [x] Write the guide\n- [ ] Review diagrams",
    ],
    [
      "Tables",
      "Choose Table for a starter grid, or select tab-separated text to convert it. Colons control column alignment.",
      "| Service | Status | Requests |\n| :--- | :---: | ---: |\n| API | Ready | 42 |\n| Web | Ready | 18 |",
    ],
    [
      "Blockquotes",
      "Prefix each line with > to quote a passage.",
      "> Keep related diagrams and notes together.",
    ],
    [
      "Alerts",
      "Use Alerts to insert a note, tip, important message, warning or caution. Keep the > on each line.",
      "> [!NOTE]\n> This guide uses the default port.\n\n> [!TIP]\n> Use a relative link.\n\n> [!IMPORTANT]\n> Save before sharing.\n\n> [!WARNING]\n> Reload replaces unsaved edits.\n\n> [!CAUTION]\n> Keep a backup.",
    ],
    [
      "Links and anchors",
      "In Files, links to notes and diagrams open preview tabs. A heading in the same document stays in this tab. Use Ctrl or ⌘ with K to insert a link.",
      "[Setup](setup.md#requirements) · [Getting started](#getting-started)\n\n[Login](../flows/login.kmd) · https://example.org",
    ],
    [
      "Wiki links",
      "Write a note name in double brackets. Files checks the same folder first, then searches the project. Include a project path for duplicate names. Add a heading with # or a label after |.",
      "[[Setup]] · [[Docs/Setup#Requirements|Before you start]] · [[flows/login.kmd|Login]]",
    ],
    [
      "Images",
      "Use a relative path, a project-root path starting with / or a web URL. Local PNG, JPEG, GIF, SVG, WebP and AVIF files can be up to 10 MiB each.",
      "![System overview](images/overview.png)",
    ],
    [
      "Saved diagrams",
      "Use image syntax to embed a static diagram or a normal link to open its editor. Use .kmd, .kermode, .mmd or .mermaid.",
      "![Login flow](flows/login.kmd)\n\n[Edit the flow](flows/login.kmd)",
    ],
    [
      "Kermode diagrams",
      "Choose Diagram to insert a fenced Kermode block. The diagram updates as you edit.",
      "```kermode\nkermode\nlayout right\nClient -> API -> Database\n```",
    ],
    [
      "Animated diagrams",
      "Choose More → Animated diagram or add a walkthrough to a Kermode flow. Press Play in the live or saved preview. Use All steps to jump to a step. For nested code samples, use four backticks around the diagram.",
      "```kermode\n" +
        lessons.find(([key]) => key === "walkthrough")[5]["First animation"] +
        "\n```",
    ],
    [
      "Mermaid diagrams",
      "Choose More → Mermaid diagram for a fenced Mermaid block.",
      "```mermaid\nflowchart LR\n  Client --> API --> Database\n```",
    ],
    [
      "Code blocks",
      "Surround code with three backticks. Add a language name for syntax highlighting in supported languages.",
      '```js\nconst status = "ready";\n```',
    ],
    [
      "Horizontal rules",
      "Separate sections with a line of three hyphens and blank lines around it.",
      "First section\n\n---\n\nSecond section",
    ],
    [
      "Footnotes",
      "Place a numbered reference in the text and a matching definition on a separate line.",
      "See the deployment notes.[^1]\n\n[^1]: The default port is 4317.",
    ],
    [
      "Math",
      "Wrap inline math in single dollar signs. Use double dollar signs on separate lines or a math code fence for a block.",
      "The area is $A = \\pi r^2$.\n\n$$\na^2 + b^2 = c^2\n$$",
    ],
    [
      "Collapsible sections",
      "Use details and summary to hide extra information. Supported HTML is sanitized before display.",
      "<details>\n<summary>Deployment checklist</summary>\n\n- [ ] Run tests\n- [ ] Publish\n\n</details>",
    ],
    [
      "Emoji",
      "Use GitHub emoji shortcodes in regular text.",
      ":white_check_mark: Ready for review :rocket:",
    ],
  ];
  const list = $("#mdExamples");
  const search = $("#mdSearch");
  for (const [name, tip, example] of features) {
    const row = document.createElement("section");
    const title = document.createElement("h3");
    title.textContent = name;
    const usage = document.createElement("p");
    usage.textContent = tip;
    const code = document.createElement("pre");
    code.textContent = example;
    row.append(
      exampleCopyButton("Markdown", name, example),
      title,
      usage,
      code,
    );
    list.append(row);
  }
  search.oninput = () => {
    const words = search.value.trim().toLowerCase().split(/\s+/);
    let count = 0;
    for (const row of list.children) {
      const text = row.textContent.toLowerCase();
      row.hidden = !words.every((word) => text.includes(word));
      if (!row.hidden) count++;
    }
    $("#mdMatches").textContent = count
      ? count + " of " + features.length + " features"
      : "No matches. Try a shorter search.";
  };
  $("#mdClear").onclick = () => {
    search.value = "";
    search.oninput();
    search.focus();
  };
  search.oninput();
}

function choose() {
  const reference = location.hash === "#reference";
  const markdown = location.hash === "#markdown";
  const guide = reference || markdown;
  $("#markdown").hidden = !markdown;
  $(".markdown-link").setAttribute("aria-current", markdown);
  $("#reference").hidden = !reference;
  $("article").hidden = guide;
  $(".reference-link").setAttribute("aria-current", reference);
  const previous = index;
  if (!guide)
    index = Math.max(
      0,
      lessons.findIndex((l) => l[0] === location.hash.slice(1)),
    );
  const [, , heading, intro, tip, items, details] = lessons[index];
  $("nav").replaceChildren();
  lessons.forEach(([key, title], i) => {
    const link = document.createElement("a");
    link.href = "#" + key;
    link.setAttribute("aria-current", !guide && index === i);
    const n = document.createElement("span");
    n.textContent = completed.has(key) ? "✓" : i + 1;
    link.classList.toggle("done", completed.has(key));
    link.append(n, title);
    $("nav").append(link);
  });
  $("progress").value = completed.size;
  $(".progress span").textContent = completed.size + " of 7 complete";
  if (guide) {
    player?.pause();
    if (markdown && !$("#mdExamples section")) setupMarkdownGuide();
    if (reference && !$("#reference tbody")) setupReference(examples, mermaid);
    $(".course").scrollIntoView({ block: "start" });
    return;
  }
  $("#count").textContent = "LESSON 0" + (index + 1);
  $("#lessonTitle").textContent = heading;
  $("#intro").textContent = intro;
  $(".note p").textContent = tip;
  // Keep practice edits when looking up syntax and returning to the same lesson.
  if (previous === index && $("#examples button")) {
    $(".course").scrollIntoView({ block: "start" });
    return;
  }
  $("#examples").replaceChildren();
  for (const [name, code] of Object.entries(items)) {
    if (code.startsWith("@") && !Object.hasOwn(examples, code.slice(1)))
      continue;
    const button = document.createElement("button");
    button.textContent = name;
    button.onclick = () => {
      $("#examples .selected")?.classList.remove("selected");
      button.classList.add("selected");
      original = code.startsWith("@")
        ? examples[code.slice(1)]
        : code.startsWith("$")
          ? mermaid[code.slice(1)]
          : code;
      $("#reset").click();
    };
    $("#examples").append(button);
  }
  $("#examples button").click();
  $("#details").replaceChildren();
  for (const [key, text] of Object.entries(details)) {
    const section = document.createElement("details"),
      title = document.createElement("summary"),
      p = document.createElement("p");
    title.textContent = key;
    p.textContent = text;
    section.append(title, p);
    $("#details").append(section);
  }
  $("#prev").hidden = !index;
  $("#finish").textContent =
    index === lessons.length - 1
      ? "Finish & open editor →"
      : "Complete & continue →";
  if (index) $(".course").scrollIntoView({ block: "start" });
  else window.scrollTo(0, 0);
  const active = $("nav [aria-current=true]");
  $("nav").scrollLeft = active.offsetLeft - $("nav").offsetLeft;
}
$("textarea").oninput = update;
$("#reset").onclick = () => {
  $("textarea").value = original;
  update();
};
$("#try").onclick = () => {
  sessionStorage.setItem("lesson", $("textarea").value);
  location.href = "/editor";
};
$("#prev").onclick = () => (location.hash = lessons[index - 1][0]);
$("#finish").onclick = () => {
  completed.add(lessons[index][0]);
  try {
    localStorage.setItem("lessons", JSON.stringify([...completed]));
  } catch {}
  if (index === lessons.length - 1) location.href = "/editor";
  else location.hash = lessons[index + 1][0];
};
Promise.all(
  ["/examples/kermode", "/examples"].map((url) =>
    fetch(url).then((r) => r.json()),
  ),
).then((data) => {
  [examples, mermaid] = data;
  window.onhashchange = choose;
  choose();
});
