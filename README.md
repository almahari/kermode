# Kermode for .NET 8 and Rust

Keep Markdown documentation alongside your diagrams. Write Kermode or Mermaid in a two-pane editor, or turn a diagram into an image or animated walkthrough from the terminal. The editor, examples, mascot, themes, and playback controls are embedded. Both the editor and command line render locally.

## Start from source

Use the **.NET 8 SDK** on Windows, macOS or Linux (x64 or ARM64). From the checkout root run

```sh
dotnet restore Kermode.csproj --locked-mode
dotnet run --project Kermode.csproj --no-restore
```

This opens http://127.0.0.1:4317. Use `dotnet run --project Kermode.csproj -- serve --port 0 --no-open` to print a free local address. Keep the terminal open and press Ctrl+C to stop. Rebuild after changing embedded files under `ui/`.

A normal build works offline with a complete SDK 8 installation. The project uses the checked-in [local NuGet source and renderer](dotnet/deps/README.md). It requires no Rust toolchain, Cargo registry, Node.js, or external package feed. The C# backend uses ASP.NET Core, the original browser UI, and a bundled WebAssembly build of the same Naiad drawing library. The earlier Rust application remains under `src/` for comparison and is independent of the .NET build.

## Run on another computer

- **Self-contained package** — Extract the artifact for your OS and architecture. Run `kermode.exe` on Windows, or `chmod +x kermode` followed by `./kermode` on macOS or Linux. These packages include .NET. MP4 export requires a separate FFmpeg installation.
- **Offline build for a computer with .NET 8** — Run `dotnet publish Kermode.csproj -c Release --self-contained false -o publish`. Copy the entire `publish` folder, including `runtimes`. On a machine with the ASP.NET Core 8 runtime or SDK, run `dotnet kermode.dll` inside that folder.

For a self-contained release, the [build workflow](.github/workflows/check.yml) fetches Microsoft runtime packs from NuGet on the build machine. A company build can supply a local mirror of those packs instead. Normal SDK builds do not need those downloads.

Kermode opens **Project files**. Choose **New diagram** to create a file in the current folder, or **Diagram editor** to open your browser drafts. In the editor, choose **Templates** to try a diagram, or **Open** to read a plain UTF-8 Kermode or Mermaid file. Type in **Code**, select a preset from the preview toolbar, and use **Style** to edit flowchart nodes. Drag the divider to resize the panes. Drag the canvas to pan, scroll to zoom and click the fit icon to recenter. If an edit fails, the last valid diagram remains visible with an error.

The browser keeps local tabs per server address. Opening a local file or template replaces an ordinary draft and can be undone during the session. When the current tab is linked to a server file or local import, a new tab opens instead. Use **Export → Kermode** or **Export → Mermaid** to keep the editable source. Reuse the same theme when reopening or rendering from the terminal. The editor accepts requests up to 1 MiB. SVG preserves vector detail. PNG and JPG export at 2× with a solid background.

### Browse and save project files

Choose **Files** in the top menu or visit [the Files page](http://127.0.0.1:4317/files). Expand folders on the left or search across the project. Select a document or diagram to open its saved version in a read-only tab on the right. You can play walkthroughs, zoom static diagrams and follow links without changing a draft. **Edit** opens the matching Markdown or diagram editor. Save and choose **Files** to return to the preview.

- Follow a link to open another preview tab. Kermode reuses the tab if the file is already open. Closing a preview leaves the file and editor drafts intact. Preview tabs survive a reload in the same browser tab.
- Drag the divider to resize the tree. **Show in file tree** locates the current file. On a phone, switch between the tree and preview with the sidebar button and return arrow.
- Use the arrow keys in the tree. On the tab strip, use Left and Right to switch and Delete to close the focused tab. Browser Back and Forward revisit files and folders.
- **Reload saved preview** reads the current file again. **Refresh files** also reloads the tree. **Diagram editor** returns to your existing diagram draft.

By default, the Rust and .NET servers both use `diagrams` under the directory where you launched Kermode. The terminal prints the full path at startup. The server creates the folder on first use. To use an existing folder, start the server with `--diagrams-dir`.

```powershell
kermode.exe serve --diagrams-dir "D:\Team diagrams"
```

```sh
kermode serve --diagrams-dir "$HOME/Documents/Diagrams"
```

- The path above the tree shows where **New folder**, **New diagram** and **New Markdown** create files and folders. Select a parent in that path to change the destination.
- Choose **Edit** on a diagram to work in **Code** with live preview. Its file path stays linked to the editor tab across reloads. A purple dot marks unsaved source edits. Browser drafts are automatic. Writing to disk requires **Save** or Ctrl+S (⌘S on macOS) in the editor.
- Choose **Files → Save as** or Ctrl+Shift+S (⌘⇧S) to save a draft or copy in the folder on screen. The tab then points to the new file. An omitted extension defaults to `.kmd` or `.mmd`. Use Save as to change the filename. Editing the title alone leaves the file path unchanged.
- Open the arrow beside **Save** in Code. **Revert to saved** restores the source Kermode last opened, reloaded or saved, even when the file has since changed on disk. **Reload from disk** reads the latest contents and updates the version used by the next save. Both ask before replacing unsaved edits. Use **Undo** to recover the previous draft.
- For files imported through **Open**, reselect the original file when reloading. The browser only has a copy. Use **Save as** to create a server file and reload it directly next time.
- If the disk copy changed since opening, Kermode keeps your draft and refuses to overwrite it. Save a copy or use **Reload from disk** to load the latest version.
- The browser works with UTF-8 `.md`, `.markdown`, `.kmd`, `.kermode`, `.mmd` and `.mermaid` sources in the configured folder. Choose a trusted, writable directory. Dot-prefixed entries, symbolic links and junctions are excluded. **Open** still imports a file from your computer and **Export** still downloads files to the browser.

### Search, organize and compare files

- Press **⌘⇧F** on macOS or **Ctrl+Shift+F** on Windows and Linux for **Global search**. Search reads saved files in this workspace, including Markdown, node labels and IDs, and walkthrough steps. Use the arrow keys and Enter to open a result. The field above the file tree filters names only.
- Use **•••** or right-click a file to **Rename**, **Move**, **Duplicate** or **Delete**. F2 renames the focused file. Delete asks for confirmation before permanently removing the disk copy. Drag a file onto a folder or breadcrumb and confirm the destination. These actions leave references in other files unchanged.
- Choose **Split view** in the preview toolbar and select a second file, or open the second file’s **•••** menu and choose **Open in split view**. Switch tabs on the left, swap previews with ⇄, or close the second pane. On small screens the panes stack vertically.
- **Table of contents** opens a collapsible list of Markdown headings in Files, the Markdown editor and the standalone preview.
- **Knowledge graph** shows saved notes and diagrams, including isolated files. Arrows follow local Markdown links, wiki links, diagram embeds and node links. Hover or focus a file to highlight its neighbors. Filter by name or path, zoom or fit the graph, and select a node to open it.

### Switch workspaces

Use the workspace menu above the file filter to switch between the main project, its top-level folders and the currently selected folder. To use a deeper folder, navigate to it in the tree first. Each workspace has its own search, graph, preview tabs and editor drafts. Paths and links resolve within the selected workspace.

Both servers accept additional trusted project directories through `KERMODE_WORKSPACES` at launch. Separate existing directories with a colon on macOS and Linux or a semicolon on Windows.

```sh
KERMODE_WORKSPACES="$HOME/Docs:$HOME/Architecture" kermode serve
```

```powershell
$env:KERMODE_WORKSPACES = "D:\Docs;D:\Architecture"
kermode.exe serve
```

### Nested diagrams

In a Kermode or Mermaid flowchart, link a service to a saved diagram. For example, save the following diagram alongside a `Services` directory containing `Auth.kmd`.

```kermode
kermode
Client -> Auth
click Auth "Services/Auth.kmd"
```

In **Files**, double-click the underlined service, tap it on a touchscreen or focus it and press Enter. Use the back arrow in the preview toolbar to return to the parent. Links to Markdown still open with one click.

### .NET server settings

Edit [appsettings.json](appsettings.json) beside `kermode`, `kermode.exe` or `kermode.dll` and restart the server. For source builds, edit the checkout's copy before building. The file ships separately even with single-file releases. The Rust build uses its existing command-line options.

```json
{
  "Kermode": {
    "DiagramsDirectory": "diagrams",
    "Workspaces": [],
    "Port": 4317,
    "OpenBrowser": true
  }
}
```

Set `"Workspaces": ["Docs", "Architecture"]` to list additional project folders in **Files**. A non-empty list replaces `KERMODE_WORKSPACES` and keeps `DiagramsDirectory` as the main project. Leave the list empty or omit it to use the environment variable. You can also supply a single string in the same format as `KERMODE_WORKSPACES`.

For the other settings, command-line options take precedence over environment variables, then the JSON settings, then the built-in defaults shown above.

| Setting | Environment variable | Command-line override |
| --- | --- | --- |
| DiagramsDirectory | `KERMODE_DIAGRAMS_DIR` | `--diagrams-dir PATH` |
| Workspaces | `KERMODE_WORKSPACES` (fallback) | — |
| Port | `KERMODE_PORT` | `--port 0` for a free port, or 1–65535 |
| OpenBrowser | `KERMODE_OPEN_BROWSER` | `--open` or `--no-open` |

The standard .NET names `Kermode__DiagramsDirectory`, `Kermode__Port` and `Kermode__OpenBrowser` also work. For these three settings the shorter names in the table win if both forms are set. Use `true` or `false` for browser launch.

The directory holds both Markdown and diagram files. Relative paths resolve from the directory where you launch Kermode. Use an absolute path to open the same project from any location, for example `"D:/Team docs"` or `"/srv/kermode/docs"`.

```sh
export KERMODE_DIAGRAMS_DIR="$HOME/Documents/Kermode"
kermode
```

### Markdown documentation

Choose **New Markdown** in the current folder, or select a `.md` or `.markdown` file and choose **Edit**. Edit the source next to a live preview. Use **Save** or Ctrl+S (⌘S on macOS) to write changes. Use **+** to create another Markdown file in this folder. A purple dot marks unsaved edits. Editor tabs and drafts are stored in this browser per server address. Closing an editor tab discards its draft after confirmation and leaves the saved file on disk. **Reload from disk** replaces it with the latest saved copy after confirmation.

Open a saved Markdown preview in a separate browser tab from the preview toolbar or use **Copy preview link** in the editor. For example, [preview Docs/Guide.md](http://127.0.0.1:4317/preview?file=Docs%2FGuide.md) opens the document by itself. [Open Docs/Guide.md in Files](http://127.0.0.1:4317/files?file=Docs%2FGuide.md) includes the tree and tabs. Append `#setup` to jump to a heading named Setup. These links require the local server running on the same port with the same project folder.

In **Files**, link to another document with `[Setup](setup.md#requirements)` or to a diagram with `[Login](../flows/login.kmd)`. Relative paths start at the current file's folder. A leading slash starts at the project root. A heading link such as `[Requirements](#requirements)` stays in the same tab. Website links open in a separate browser tab.

You can also write `[[Setup]]`, `[[Docs/Setup#Requirements|Before you start]]` or `[[flows/login.kmd|Login flow]]`. An omitted extension defaults to `.md`. Files checks the current folder first for a bare name, then looks for a unique match in the project. Use a project path to disambiguate, or start a relative path with `./` or `../`. In a Kermode or Mermaid flowchart, add `click A "Docs/Setup.md"` after defining node A to link it to a file. Open the diagram in **Files** and click the underlined node to follow the link.

Open **Help → Markdown** to search supported features and copy examples. Select multiple lines and choose **Tasks** to turn each into a checkbox, or select tab-separated text and choose **Table**. Use **Alerts** for notes, tips, important messages, warnings and cautions. The **More** menu includes code blocks, Mermaid, saved diagrams, horizontal rules, footnotes, collapsible sections and math.

The embedded renderer supports GitHub-flavored Markdown, including tables, task lists, strikethrough, autolinks and fenced code. It also handles footnotes, alerts, emoji shortcodes, math and common syntax highlighting. HTML is sanitized. GitHub account and repository features such as issue lookups are unavailable locally.

````markdown
# Setup

- [x] Document the API
- [ ] Review the [deployment guide](deploy.md)

![Screenshot](images/setup.png)
![Saved diagram](../flows/login.kmd)

```kermode
kermode
layout right
Client -> API -> Database

walkthrough "Request" {
  step "Send request" {
    flow Client -> API duration 2s
  }
  step "Read data" {
    flow API -> Database duration 2s
  }
}
```
````

Choose **More → Animated diagram** or add a walkthrough to a flow inside a `kermode` fence. Press **Play** in the editor or the saved preview. Each block has independent playback controls. Use four backticks for the outer fence if a step contains triple-backtick snippets. Mermaid flowcharts support the same walkthroughs with `%% ` before each walkthrough line.

Fenced diagrams without walkthroughs stay static. Image syntax renders existing diagram files as static diagrams. A diagram link opens a preview tab in **Files** and the diagram editor from standalone Markdown pages. Local PNG, JPEG, GIF, SVG, WebP and AVIF images can be up to 10 MiB each. Remote HTTP(S) images load directly from their hosts.

The Markdown dependencies are embedded in `ui/gfm.min.js` and `ui/gfm.min.css`. Only when updating them, run `npm ci && npm run build` in `tools/markdown` and rebuild Kermode.

### Rust build

With a Rust toolchain supporting edition 2024, run `cargo run --locked -- serve --port 4317` or `cargo build --release --locked`. Cargo needs the packages in `Cargo.lock` available locally or through its registry. Both backends embed the same editor, importers and interactive player. The additional native arrow styling options are specific to .NET.

### Editing diagrams

Open **Help → Quick reference** to search shapes, arrows, layout, walkthroughs and chart syntax in one table. Filter by topic or include `Kermode` or `Mermaid` in your search. **Copy** gives you a complete runnable example. The .NET build also lists its extra Kermode arrow styles.

- In Code, select **+** for another local draft. Each tab retains its own name, theme, source and session undo history. Closing a tab removes its local draft.
- Use **Tools** or Ctrl+Space to suggest commands and node IDs. Hover over keywords for hints. Select an error to jump to the reported line.
- Use F2 to rename a node in a flowchart. This updates recognized references, including walkthrough actions, and preserves quoted labels and fenced content. Use F12 to find its definition. Click a node or link in Preview to navigate simple flowcharts. For complex Mermaid syntax check the selected source line before editing.
- Use Ctrl+F or Command+F to find text, highlight matching nodes, and replace one or all literal matches. Shift+Alt+F formats common flowchart lines and indents walkthrough blocks.
- **Tools → Fold & navigate** shows collapsible groups, walkthroughs and snippets. Click a line to edit it. Select text and use **Insert snippet** to save a reusable fragment in this browser.

### Move shapes in Preview

In a Kermode flow or a simple Mermaid flowchart, drag a shape to move it. Arrows follow the shape as you drag. Release to update its center in the source with a single undoable edit. Kermode writes `place Auth 320 140` and Mermaid writes `%% @place Auth 320 140`. Both the Rust and .NET apps use those coordinates for playback and exports.

- Click a shape to find its code. Double-click to edit its label while keeping its ID and connections.
- Align centers using the dashed guides. **Snap** adds a 20-unit grid. Hold **Shift** to move along one axis, **Alt** (Option on Mac) to ignore snapping, or press **Esc** to cancel.
- Drag empty canvas space to pan. Use **Fit** to bring the whole diagram back into view.
- Select a pinned shape and click the crossed-out pin in Preview or **Style → Reset position** to restore automatic placement and keep its colors. **Reset node** also clears standalone style overrides.
- Choose **All steps** beside the step counter to pause and see every step in the current scenario. Parallel branches appear under the step that starts them, even when they finish later. Select a step title to jump to it, select a choice to follow its destination scenario, or press **Esc** to keep your place. You can copy individual code and log blocks or choose **Hide code & logs** for a shorter list. This also works in exported HTML.
- Choose **Hide animation** in Preview to pause the walkthrough and see the full diagram with zoom and pan. **Show animation** returns to the paused player. This choice applies to the current tab during editing and leaves exports unchanged. If a walkthrough fails to render, you can still view a valid base diagram while the editor shows the error.
- Dragging a walkthrough shape pauses playback. The placement applies to every step and scenario.

The Snap control appears on flowcharts that support manual placement. Connections try to route around intervening shapes when a node is pinned. Leave room between shapes, since crowded or overlapping nodes can still obscure arrows and labels.

### Import from data or code

Select **Import**, choose a format, then paste text or select local files. **Try example** supplies a working input for each format. **Generate source** checks the generated diagram with your local renderer. Review and edit the output, then choose **Open in new tab**. Only the resulting diagram becomes a draft. Remove sensitive data before importing or sharing.

| Input | What becomes a diagram |
| --- | --- |
| SQL DDL | Tables, columns, simple primary keys and references. The ER view assumes one-to-many relationships. |
| OpenAPI or Swagger | HTTP paths, operations, service tags and response codes from JSON or YAML |
| JSON or XML | Keys, types, nested elements and attribute names. Values are omitted. |
| Docker Compose | Services, dependencies, links and named volumes |
| Kubernetes | Manifest collections, workload selectors, ingress routes and containers |
| Terraform | Resource, data and module blocks with direct HCL references |
| C# | Select a solution together with its project files to include ProjectReference edges. A solution alone can omit dependencies. |
| Java | Declared classes and interfaces, inheritance and simple type references across selected files |
| HAR | HTTP request and response sequence. Paths remain visible. Headers, query strings and bodies are omitted. |
| OpenTelemetry | OTLP JSON resourceSpans or a spans array. Each trace becomes a walkthrough in start order. Playback scales durations to 0.9–8 seconds and the displayed latency retains the measured milliseconds. |
| Git | Paste `git log --all --pretty=format:"%h\|%p\|%s"` output for a commit graph including merges. |
| Logs | Timestamped lines or JSON Lines as an event timeline |

Imports run in the browser. They read common declarations and relationships without executing projects, resolving external references or evaluating infrastructure plans. Check inferred dependencies, particularly for dynamic configurations, aliases and complex SQL. Use small excerpts for large systems. File inputs are limited to 5 MiB in total and most graph imports to 300 nodes. YAML support uses a bundled copy of [js-yaml 4.3.2](licenses/js-yaml.txt).

## Headless usage

These examples assume `kermode` is on your PATH. From the checkout, replace it with `dotnet run --project Kermode.csproj --`. For repeated commands or SVG output on stdout, build once with `dotnet build -c Release` and use `dotnet bin/Release/net8.0/kermode.dll`.

```sh
kermode example --syntax kermode
kermode example --syntax kermode Flow | kermode render - -o flow.svg
kermode render process.kmd --theme forest -o process.png
kermode example
kermode example "Sequence"
kermode themes
kermode example Flowchart | kermode render - --theme bloom -o order.svg
kermode render shop.mmd -o shop.png --theme forest --scale 3
kermode render shop.mmd -o shop.jpg
```

Input defaults to stdin. Omit the output path for SVG on stdout. Existing output files are replaced. Diagnostics go to stderr. A failed render exits nonzero. Raster scale ranges from 0.1 to 8. The rasterizer limits output to 16,384 pixels per side and about 33.5 million pixels overall. It uses embedded Liberation Sans, skips external images and HTML labels, and may lack glyphs for some scripts. Prefer SVG for those diagrams.

## Kermode syntax

Open **Templates → Kermode**, or type a header directly. The badge next to Code and Style shows the detected language. A first meaningful line starting with the word `kermode` selects the new parser. Blank lines and `//` comments are allowed before it. Everything else goes to the existing Mermaid parser. Detection works on stdin and in files regardless of extension. Source export uses `.kmd` for Kermode and `.mmd` for Mermaid. Switching templates replaces the current draft and can be undone. It does not translate your existing code.

### Flows

The shortest form uses the IDs as labels. A connection creates any missing nodes.

```text
kermode
layout right
Plan -> Build -> Ship
```

For more control, declare the nodes and give them labels. This example defines a reusable task component and uses it twice.

```text
kermode flow
layout down
gap 72
links #695594

// Component name, shape and shared colors
component task box fill #dcfce7 stroke #16a34a text #14532d

pill start "Draft ready"
diamond review "Approved?"
task publish "Publish"
task revise "Request edits"

start -> review
review -> publish "Yes"
review => revise "No"
style revise fill #ffedd5 stroke #ea580c text #9a3412
```

| Instruction | Effect |
| --- | --- |
| `layout down`, `up`, `left`, `right` | Layer nodes in the chosen direction. Down is the default. |
| `layout grid 3` | Place nodes in first-seen order across three columns. |
| `gap 80` | Set automatic spacing in SVG units, from 10 to 1000. |
| `box api "Store API"` | Declare an ID and optional label. Other shapes are `pill`, `diamond`, `circle` and `database`. `node` is an alias for `box`. |
| `document form "Order form"`, `hexagon check "Validate"`, `subroutine pay "Pay"` | Draw a page with a wavy edge, a preparation step or a reusable process. |
| `component service box fill #e3efff` | Define a reusable named shape with optional colors. Use it as `service api "API"`. |
| `a -> b "Yes"`, `a => c "No"` | Solid and dashed arrows with optional labels. Chain multiple arrows on one line. |
| `a -.-> b`, `b ==> c`, `c <-> d` | Dotted, thick and two-way arrows. `<-->` also works for two-way links. |
| `links #635e71` | Set the default arrow color. The .NET app also accepts `curve rounded` and `radius 16` on separate lines. |
| `style api fill #ffffff stroke #333333 text #000000` | Override any subset of node colors. The same properties work on declarations and components. |
| `click api "../Docs/API.md#requests"` | Open a project file from a node in the Files preview. Define the node first. |
| `place api 200 100` | Pin a node center at X and Y, including negative coordinates. |

Use one instruction per line. IDs begin with an ASCII letter or underscore, then allow letters, digits, underscores and hyphens. Labels are single-line double-quoted strings with JSON escapes. Use `//` for comments and six-digit hex colors. Declare components before using them. Apply `style` and `place` after a node first appears. The Style tab writes those instructions. Reset removes the standalone overrides, preserving the declaration.

Kermode flows support up to 500 nodes and 1,000 links. Automatic layout uses the Naiad graph engine with Kermode's own C# parser and SVG drawing code. Grid and manually positioned links start with direct lines. With pinned nodes, the renderer checks for obstacles and tries routes with one or two turns.

### Groups and layers

Open **Templates → Kermode → Groups and layers** for a login diagram, or run `kermode example --syntax kermode "Groups and layers"`. Both Rust and .NET support containers in Kermode flowcharts.

```text
kermode flow
layout down

layer app "Application" {
  group identity "Identity" {
    box auth "Auth service"
    box token "Session service"
  }
}
layer data "Storage" {
  database users "Users"
}
auth -> token
auth -> users
style data fill #eefbf5 stroke #56ac8b text #165e48
```

- Use `layer` at the top level. `layout down` stacks horizontal bands and `layout right` creates columns. `up` and `left` reverse the order. Siblings inside each container follow declaration order along the other axis.
- Nest `group` inside a layer or another group. Give each container and node a unique ID. Put the opening brace on the declaration line and the closing brace on its own line. Declare nodes before connecting across boundaries.
- Drag a header to move the whole container, including pinned descendants. `place identity 300 180` sets the layout anchor. Explicit child positions stay absolute, and boundaries resize to include them. Double-click a title to rename it.
- Click the triangle or use **Groups and layers** in Preview. `collapse identity` folds the group and keeps external connections. `hide data` removes the band and its links. The controls update the source before any walkthrough. Remove either line to reverse it.
- Inside a walkthrough step, `highlight identity`, `pulse app`, `zoom data`, `hide data` and `show data` target whole containers. Playback preserves the layout. An internal flow becomes a pulse when its group is collapsed. A source-level `hide` removes the target for the whole walkthrough.

### Mix arrow styles

In either app, open **Templates → Kermode → Shapes and arrows** or try this flow.

```text
kermode
layout right
document form "Order form"
hexagon check "Validate"
subroutine pay "Take payment"
database db "Ledger"
form -.-> check ==> pay <-> db
```

A two-way arrow is one connection. A walkthrough can use `flow pay -> db` or `flow db -> pay` to choose the direction. The new arrow symbols apply to flowcharts. Sequence messages still use `->` and `=>`. Existing custom components named `document`, `hexagon` or `subroutine` keep their own shape after declaration.

For additional options in .NET 8, open **Templates → Kermode → Mixed arrows**. In **Style → Arrows**, select a connection, choose a route and line settings, then click **Apply arrow**. **Reset arrow** restores the diagram defaults and the original arrow style. Each connection in a chain has its own entry. On two-way links, `head` applies to both ends.

```text
kermode flow
layout right
curve rounded
radius 16
UI -> Auth width 3 -> DB "Read" curve smooth color #1676ce
Auth -> Token "Allow" curve straight color #0b966e head open
Auth => Audit "Record" head diamond
```

Put options after the destination and optional quoted label, before the next arrow. Only that link changes. Walkthroughs and exports follow the same paths.

| Option | Values |
| --- | --- |
| `curve` | `auto` (default), `straight`, `smooth`, `step` or `rounded` |
| `radius` | 0–200 SVG units, default 12. Rounded corners shrink to fit short segments. |
| `color` | A six-digit hex color, e.g. `#1676ce` |
| `width` | 0.5–10 SVG units, default 1.8 |
| `pattern` | `solid`, `dashed` or `dotted` |
| `head` | `arrow`, `open`, `diamond`, `circle` or `none` |

Aligned nodes may have a direct route with no visible bends. For a preview of all three routes, try a branch with destinations at different heights.

### Messages and charts

```text
kermode sequence
actor app "Mobile app"
actor api "Order service"
app -> api "Check stock"
api => app "Available"
```

```text
kermode pie
title "Orders"
"Online" 64
"Retail" 36
```

Replace `pie` with `bar` or `line` for the same data. Pie values must be positive. For `kermode timeline`, use quoted date and event pairs such as `"March" "Pilot launch"`. Charts accept an optional leading title. These five modes use the existing chart renderers. Avoid semicolons, embedded double quotes and `%%` in their labels, and colons in timeline entries.

Use Mermaid for the rest of its diagram catalog, including classes, ER diagrams, Gantt charts and mind maps. All existing Mermaid commands and the default example list still work.

## Mermaid styling and layout

For automatically laid out Mermaid flowcharts, **Style → Arrows** writes one `linkStyle` rule per edited connection. Mermaid counts links from zero in source order. Use the arrow syntax itself to choose the head. Adding `linkStyle` switches simple Bloom flows to Mermaid layout and is incompatible with manual `%% @place` directives.

```mermaid
flowchart LR
    Auth --> DB
    Auth --> Token
    Auth --> Audit
    linkStyle 0 interpolate basis stroke:#1676ce,stroke-width:3px
    linkStyle 2 interpolate rounded stroke:#7856ce,stroke-dasharray:6 5
```

Bloom is the initial Kermode preset. It colors simple flowcharts by shape and branch position. For the renderer's standard geometry choose **Default**. Try Forest, Neutral, Dark, Neo, Redux and Classic variants with the theme picker. Individual diagram families use different subsets of the theme variables. Mermaid source configuration can override preset values.

```mermaid
flowchart LR
    A[Review] --> B[Publish]
    style B fill:#dcfce7,stroke:#16a34a,color:#14532d
    %% @place A 100 80
    %% @place B 390 80
```

The Kermode comment `%% @place ID X Y` sets the node center in SVG units, increasing right and down. Other Mermaid readers treat it as a comment. Use simple flowcharts with rectangles, pills, decisions and plain arrows. Move a node in Preview or edit the coordinates directly. Remove its placement line to restore automatic placement.

Advanced flowcharts use native Mermaid layout. Use `TD`, `BT`, `LR` or `RL` for direction, block columns and spaces for grid layouts, or the placement features of the chart type. Use Mermaid theme variables for diagram-wide custom colors, for example

```mermaid
---
config:
  theme: base
  themeVariables:
    pie1: "#2ca982"
    pie2: "#7758dd"
---
pie
  "Complete" : 70
  "Pending" : 30
```

## Walkthroughs

Open **Help** for the interactive field guide or choose **Templates → Login walkthrough** in either language. The editor’s Walkthrough tab creates a scenario, adds and edits steps and lets you drag steps or move them with arrows. Choose an action, pick its targets, set seconds and color, then select **Insert**. **Run together** wraps the action code in a parallel block. Save the step to update the source. Put each block on separate lines for visual editing.

The preview highlights the current path and displays explanations. Click a step or timeline bar to jump. Play, pause, restart, go back or forward a step, scrub, choose a speed or loop. The scenario selector switches between outcomes without duplicating the diagram.

Append walkthroughs to a **Kermode flow**. In a **Mermaid flowchart**, put `%% ` before every walkthrough line to preserve compatibility with other Mermaid readers. Other chart families retain their static export options.

````text
kermode flow
layout right
ui -> auth
auth -> db
auth -> audit

walkthrough "Sign in" {
  step "Submit credentials" {
    description "The form sends a sign-in request."
    flow ui -> auth duration 2s
  }
  step "Check the account" {
    description "Check the record and log the attempt concurrently."
    ```sql
    SELECT id, status FROM users
    WHERE email = $1;
    ```
    ```log
    10:42:03 INFO  Account lookup started
    10:42:03 INFO  Found one record in 8 ms
    ```
    parallel wait all {
      branch "Account" {
        flow auth -> db duration 1s
        flow db -> auth duration 1s
        pulse auth duration 2s
      }
      branch "Audit" {
        flow auth -> audit {
          color #14805a
          duration 3s
          description "Record the attempt."
        }
      }
    }
  }
  step "Respond" {
    flow auth -> ui
  }
}
````

In **Walkthrough → Edit**, select **+ Code** or **+ Logs** and paste the text. A language label is optional. Save the step, then select a snippet in the player to pause and read it. **Copy** copies its full text. Every step of **Login walkthrough** includes code and example logs for both outcomes.

In source, place a fenced block directly inside the step. Use three backticks followed by a language name for code or `log` for logs. Close with the same number of backticks on a separate line. Use a longer fence if the text contains a fence. Kermode removes the opening fence’s indentation and preserves relative spacing and blank lines. Snippets are displayed literally and add no time. Remove secrets before sharing. The editor and HTML retain all snippets. Fixed exports show up to 18 rows of snippets per step, including labels and wrapped lines, with a notice for longer content.

| Construct | Behavior |
| --- | --- |
| `step "Title" {` | Actions run sequentially. A numbered step can use a separate `title "…"` line. |
| `flow A -> B` | Traverse the first matching connection. A reverse flow can reuse the same path. |
| `highlight A`, `pulse A`, `zoom A` | Focus on one node for the action duration. |
| `hide A`, `show A` | Change visibility until another visibility action overrides it. |
| `duration 2s`, `color #7445ee` | Set action defaults in a step or branch, or override an individual action. Default duration is two seconds per action. |
| `description "…"` | Explain a step or active branch. |
| `delay 500ms` | Insert a delay or append it to an action to offset its start. |
| `wait` | Pause interactive playback at this point until Play. Timed exports continue. |
| `parallel wait all {` | Start children simultaneously and join after all finish. This is also the default for `parallel {`. |
| `parallel wait any {`, `parallel wait 2 {`, `parallel wait none {` | Continue after the first, second or zero completions. Remaining actions keep running. |
| `branch "Name" {` | Run nested actions in order as one branch. |
| `background {` | Start a sequence and continue immediately. |
| `repeat 3 {` or `loop 3 {` | Repeat the sequence a fixed number of times, up to 100. |

Use closing braces to end blocks. Nested groups share the timeline. Give each scenario a distinct name to show conditional outcomes such as success and failure. The viewer chooses a scenario. The player does not execute application logic. Diagrams use exact node IDs. Each scenario supports 2,048 expanded actions and up to 24 hours.

### Interactive scenes

Try **Templates → Kermode → Order replay**. Inspect the request, play to the breakpoint, then choose a database outcome. Choose Timeout, Retry and Recovered to see a failure path without contacting a real system.

Use **Walkthrough → Edit → + Scene**, or put one `scene` fence directly inside a step alongside actions. Use valid JSON. In Mermaid prefix every walkthrough line, including the fences, with `%% `.

````text
kermode
App -> Orders
walkthrough "Submit" {
  step "Send" {
    ```scene
    {
      "traceId": "order-42",
      "request": {"method":"POST","path":"/orders","body":{"id":42}},
      "variables": {"attempt":1},
      "queue": {"Jobs":["#42"]},
      "choices": {"Save":"Complete","Retry":"Submit"}
    }
    ```
    flow App -> Orders
  }
}
walkthrough "Complete" {
  step "Confirm" {
    ```scene
    {"database":{"Orders":{"42":{"state":"paid"}}},"response":{"status":201},"status":"ok"}
    ```
    flow Orders -> App
  }
}
````

- `request`, `response` and `payload` add inspectable details. Click the moving label or open the corresponding panel.
- `traceId` and `variables` carry forward inside a scenario. Set a variable to null to remove it. `queue` replaces the listed queues with arrays of messages. `database` maps table names to records keyed by ID. A record replaces the previous value, and null deletes it. Seeking reconstructs state from the start of that scenario.
- `"lines":[1,3,4]` highlights one-based lines in the selected code block in order across the step. `"breakpoint":true` stops playback when entering the step. `choices` maps buttons to existing scenario names. Selecting a choice starts that scenario at its first step with fresh state.
- `status` adds a badge and an optional sound cue. Use **+ Audio** to attach a local recording up to 600 KiB to a step. Use short clips that fit the step duration and total request limit. Enable **Sound** to hear them. Audio is embedded as a `narration` fence and is included in exported source and HTML.
- Use **HTML** for interactive choices, state displays, sound and narration. Static and timed visual exports follow one scenario and show the underlying scene JSON as snippet text.

### Share a walkthrough

```sh
kermode example --syntax kermode "Login walkthrough" > login.kmd
kermode render login.kmd -o login.html
kermode render login.kmd --animated -o login.svg
kermode render login.kmd --scenario "Invalid password" -o failure.gif
kermode render login.kmd -o login.mp4
kermode render login.kmd -o steps.pdf
kermode render login.kmd --step 4 -o session.png
```

- HTML is self-contained and interactive, including all scenarios, explanations, timing and pauses. It works offline in a modern browser.
- Animated SVG uses SMIL. Open it in an SVG animation-capable viewer. Plain SVG stays static by default.
- GIF loops. MP4 uses a local FFmpeg with libx264. Set `KERMODE_FFMPEG` to the executable, place `kermode-ffmpeg` (with .exe on Windows) beside the Kermode binary or install ffmpeg on PATH. Both movie formats sample at 10 fps with a three-minute limit and an 880-pixel maximum side.
- PDF provides one illustrated page per step. Use `--step N` for a one-based midpoint snapshot in SVG, PNG or JPEG. The editor exports snapshots of the selected step.
- Single-scenario exports default to the first scenario. Select another by name with `--scenario`. Timed formats use the authored schedule at normal speed. Control playback speed and switch scenarios in HTML.

## Coverage and tests

Kermode uses [Naiad 0.2.1](https://crates.io/crates/naiad/0.2.1) with all diagram features and [naiad-raster](https://crates.io/crates/naiad-raster). The [fourteen Kermode templates](ui/kermode.json) exercise the new syntax. The [41 runnable Mermaid examples](ui/examples.json) cover the [Mermaid 13.0.0 catalog](https://mermaid.js.org/intro/) including both C4 notations, four railroad syntaxes, JSON, YAML, ZenUML and Info. Coverage is by diagram family. Browser-specific interactions, custom plugin loading and identical output for every Mermaid input are outside the compatibility tests.

Run `dotnet run --project tests/net8 -c Release` for the offline .NET tests. They render every template in SVG, PNG and JPEG, check both login paths in every theme, and exercise layouts, validation, scheduling, snippets, and walkthrough exports. The [CI workflow](.github/workflows/check.yml) builds, tests and publishes packages for Windows, macOS and Linux.

For optional browser checks, start the server, then in a second terminal run

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium firefox webkit
node tests/editor.cjs
node tests/walkthrough.cjs
node tests/studio.cjs
node tests/placement.cjs
node tests/groups.cjs
node tests/reference.cjs
node tests/importers.cjs
node tests/scenes.cjs
```

The Files and workspace tests each start a server in a temporary directory. Run `node tests/files.cjs` and `node tests/projects.cjs` after `cargo build` or set `KERMODE_EXE` to the path of a built Rust or .NET executable before running the test.

## AI skill

Copy [skills/kermode-diagrams](skills/kermode-diagrams/SKILL.md) into your agent's skills directory, such as `~/.agents/skills/kermode-diagrams`. With the CLI installed, ask the agent to use `$kermode-diagrams` to create a diagram and export it. The skill also covers Markdown documentation, static diagram embeds, interactive walkthroughs and local preview links. For example, ask “Use $kermode-diagrams to document the order lookup in Docs/Orders.md with a playable Kermode flow and verify the saved preview.”
