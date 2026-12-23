# Kermode

Write Kermode or Mermaid in a live two-pane editor or generate SVG, PNG and JPEG from a terminal. One Rust binary embeds the editor and runs the same rendering pipeline for both workflows. The editor uses your browser on loopback. Rendering runs locally and the CLI needs no browser or Node installation.

## Start

Install a recent stable Rust toolchain with [rustup](https://rustup.rs/). On Windows use the MSVC toolchain and Visual Studio C++ build tools. From this directory on Windows, macOS or Linux run

```sh
cargo install --locked --path .
kermode
```

For development use `cargo run --locked`. Rebuild after changing embedded files under `ui/`. The default address is http://127.0.0.1:4317. Use `kermode serve --port 0 --no-open` to print a free local URL without launching a browser. Stop the server with Ctrl+C.

Choose **Templates** to try a diagram, or **Open** to read a plain UTF-8 Kermode or Mermaid file. Type in **Code**, select a preset from the preview toolbar, and use **Style** to edit flowchart nodes. Drag the divider to resize the panes. Drag the canvas to pan, scroll to zoom and click the fit icon to recenter. If an edit fails, the last valid diagram remains visible with an error.

The browser keeps one local draft per server address. Opening a file or template replaces it and can be undone during that session. Use **Export → Kermode** or **Export → Mermaid** to keep the editable source. The preset picker is separate from source, so reuse the same theme when reopening or rendering from the terminal. The editor accepts requests up to 1 MiB. SVG preserves vector detail. PNG and JPG export at 2× with a solid background.

## Headless usage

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
| `component service box fill #e3efff` | Define a reusable named shape with optional colors. Use it as `service api "API"`. |
| `a -> b "Yes"`, `a => c "No"` | Solid and dashed arrows with optional labels. Chain multiple arrows on one line. |
| `links #635e71` | Set the color of all arrows. |
| `style api fill #ffffff stroke #333333 text #000000` | Override any subset of node colors. The same properties work on declarations and components. |
| `place api 200 100` | Pin a node center at X and Y, including negative coordinates. |

Use one instruction per line. IDs begin with an ASCII letter or underscore, then allow letters, digits, underscores and hyphens. Labels are single-line double-quoted strings with JSON escapes. Use `//` for comments and six-digit hex colors. Declare components before using them. Apply `style` and `place` after a node first appears. The Style tab writes those instructions. Reset removes the standalone overrides, preserving the declaration.

Kermode flows support up to 500 nodes and 1,000 links. Automatic layout uses the Naiad graph engine with Kermode's own Rust parser and SVG drawing code. Grid and manually positioned links use direct lines. Check spacing and crossings when overriding the automatic route.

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

Bloom is the initial Kermode preset. It colors simple flowcharts by shape and branch position. For the renderer's standard geometry choose **Default**. Try Forest, Neutral, Dark, Neo, Redux and Classic variants with the theme picker. Individual diagram families use different subsets of the theme variables. Mermaid source configuration can override preset values.

```mermaid
flowchart LR
    A[Review] --> B[Publish]
    style B fill:#dcfce7,stroke:#16a34a,color:#14532d
    %% @place A 100 80
    %% @place B 390 80
```

The Kermode comment `%% @place ID X Y` sets the node center in SVG units, increasing right and down. Other Mermaid readers treat it as a comment. Use simple flowcharts with rectangles, pills, decisions and plain arrows. Arrow endpoints follow moved nodes. Leave space between nodes and check for crossings because explicit placements bypass automatic collision avoidance. Remove a placement line to restore automatic placement. The Style tab's reset button removes the selected node's standalone style and placement lines.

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

## Coverage and tests

Kermode uses [Naiad 0.2.1](https://crates.io/crates/naiad/0.2.1) with all diagram features and [naiad-raster](https://crates.io/crates/naiad-raster). The [nine Kermode templates](ui/kermode.json) exercise the new syntax. The [40 runnable Mermaid examples](ui/examples.json) cover the [Mermaid 13.0.0 catalog](https://mermaid.js.org/intro/) including both C4 notations, four railroad syntaxes, JSON, YAML, ZenUML and Info. Coverage is by diagram family. Browser-specific interactions, custom plugin loading and identical output for every Mermaid input are outside the compatibility tests.

`cargo test --locked` checks all enabled detectors against the examples, parses each SVG, exercises both raster formats and tests theme changes with placement. Run `cargo clippy --all-targets -- -D warnings` for linting. The [CI workflow](.github/workflows/check.yml) tests and builds release artifacts on all three operating systems.

For optional browser checks, start the server, then in a second terminal run

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium firefox webkit
node tests/editor.cjs
```

## AI skill

Copy [skills/kermode-diagrams](skills/kermode-diagrams/SKILL.md) into your agent's skills directory, such as `~/.codex/skills/kermode-diagrams`. With the CLI installed, ask the agent to use `$kermode-diagrams` to create a diagram and export it. The skill uses the example catalog, saves editable Kermode or Mermaid, and renders directly from the shell.
