---
name: kermode-diagrams
description: Create, revise, validate and export Kermode and Mermaid diagrams with the headless Kermode Rust CLI. Use for diagram-as-code, Kermode .kmd and Mermaid .mmd files, Kermode themes and SVG, PNG or JPEG diagram requests without opening the editor.
---

Use `kermode render` explicitly. Running bare `kermode` or `kermode serve` opens an editor. If the binary is missing and the Kermode checkout is available, substitute `cargo run --locked --manifest-path /path/to/kermode/Cargo.toml --` for `kermode`.

1. Preserve the language of existing sources. A first meaningful line starting with the word `kermode` selects Kermode. Other input uses Mermaid. For new diagrams honor the user's choice. Use Kermode for simple flows, reusable styled shapes, grids, sequences, pies, bar charts, line charts or timelines. Use Mermaid for other diagram families and when the target requires Mermaid.
2. Run `kermode example --syntax kermode` or `kermode example` (Mermaid) to list templates. Fetch tested syntax with `kermode example --syntax kermode Grid` or `kermode example "Entity relationship"`. Save UTF-8 .kmd or .mmd without Markdown fences. Choose a palette with `kermode themes`. Bloom is the default. Use `--theme default` for Mermaid's standard layout and colors.
3. Render to the requested path with `kermode render model.mmd --theme forest -o model.svg`. For raster output use `-o model.png --scale 2` or `-o model.jpg`. File extension selects format. Stdin is available via `kermode render - -o model.svg`. Without -o the command prints SVG.
4. Check exit status and warnings. Fix reported syntax errors and rerun. For layout changes inspect a PNG at scale 1 when possible. Check label clipping, contrast, branch direction and crossings. Return the requested artifact and editable source with the theme or reproduction command.

## Kermode

```text
kermode flow
layout right
component task box fill #dcfce7 stroke #16a34a text #14532d
task review "Review"
task publish "Publish"
review -> publish "Ready"
place review 100 80
place publish 390 80
```

Use `kermode render process.kmd -o process.svg`. For quick flows, `kermode` followed by a new line with `A -> B -> C` creates three boxes. Use `=>` for dashed edges. Declare box, circle, database, diamond or pill nodes. Define a component before its instances. Use `style ID fill #112233` and `place ID X Y` after a node appears. Colors take six hex digits. Layouts include down, up, left, right and grid N. Use `//` comments. Keep grid and pinned edges clear of other nodes. Use the matching template for non-flow modes.

## Mermaid

For manual placement, start with a simple Mermaid flowchart. Node centers use SVG units, increasing right and down. Allow room for labels and arrows. Keep the placement comments in the source. Example:

```mermaid
flowchart LR
    A[Review] --> B[Publish]
    style B fill:#dcfce7,stroke:#16a34a,color:#14532d
    %% @place A 100 80
    %% @place B 390 80
```

Placement supports simple boxes, pills and diamonds with plain arrows. For complex diagrams use native direction, ordering, groups or block columns. Use the CLI's diagnostics to resolve unsupported combinations. Raster exports skip external images. Verify the result if using image nodes or non-Latin text.
