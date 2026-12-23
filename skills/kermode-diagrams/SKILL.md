---
name: kermode-diagrams
description: Create, revise, validate and export Kermode and Mermaid diagrams with the headless Kermode CLI. Use for diagram-as-code, Kermode .kmd and Mermaid .mmd files, Kermode themes, animated flow walkthroughs, parallel branches, interactive HTML, SVG, PDF, GIF, MP4, PNG or JPEG diagram requests without opening the editor.
---

Use `kermode render` explicitly. Running bare `kermode` or `kermode serve` opens an editor. For this .NET 8 checkout, run `dotnet build /path/to/kermode/Kermode.csproj -c Release` once and substitute `dotnet /path/to/kermode/bin/Release/net8.0/kermode.dll` for `kermode`. The project includes its dependencies for offline builds. Prefer this command when another Kermode version is on PATH. For a published folder, use the included executable directly.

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

Use `kermode render process.kmd -o process.svg`. For quick flows, `kermode` followed by a new line with `A -> B -> C` creates three boxes. Declare box, circle, database, diamond, pill, document, hexagon or subroutine nodes. Use document for a file, hexagon for preparation and subroutine for a reusable process. Both Rust and .NET support solid `->`, dashed `=>`, dotted `-.->`, thick `==>` and two-way `<->` (also `<-->`) links in flows. Try `kermode example --syntax kermode "Shapes and arrows"`. In walkthroughs use `flow A -> B` or `flow B -> A` regardless of the link style. Sequence messages use only `->` and `=>`. Define a component before its instances. Use `style ID fill #112233` and `place ID X Y` after a node appears. Colors take six hex digits. Layouts include down, up, left, right and grid N. Use `//` comments. Use the matching template for non-flow modes.

Preserve existing pins when editing a diagram. Preview dragging writes `place ID X Y` for Kermode or `%% @place ID X Y` for simple Mermaid flowcharts. Update that line in place before any walkthrough. Coordinates are node centers in SVG units, increasing right and down. Remove just the placement to restore automatic layout. Both renderers try to route around obstacles when a node is pinned. Check for overlapping nodes and clipped labels in dense diagrams.

For mixed arrow styles in .NET 8 flows, start with `kermode example --syntax kermode "Mixed arrows"`. Put options after a target and its optional quoted label, before the next arrow. Each link is independent, including links in a chain. Standalone `links #7856ce`, `curve rounded` and `radius 16` lines set diagram defaults. Use `curve auto|straight|smooth|step|rounded`, `radius` (0–200), `color #RRGGBB`, `width` (0.5–10), `pattern solid|dashed|dotted` and `head arrow|open|circle|diamond|none`. Verify the route in a PNG. Aligned nodes may need no bend.

```text
kermode flow
layout right
UI -> Auth width 3 -> DB "Read" curve smooth color #1676ce
Auth -> Token "Allow" curve straight head open
Auth => Audit "Record" curve rounded radius 16 head diamond
```

## Groups and layers

In Rust and .NET, start with `kermode example --syntax kermode "Groups and layers"`. Use top-level layers for tiers, nested groups for boundaries and unique IDs throughout. Declare members before cross-group links. Put closing braces on separate lines.

```text
kermode flow
layout down
layer app "Application" {
  group identity "Identity" {
    box auth "Auth"
    box session "Session"
  }
}
layer data "Storage" {
  database db "Accounts"
}
auth -> session
auth -> db
style identity fill #eeeaff stroke #8865dd text #432681
```

`layout down` stacks bands. `layout right` makes columns. Use `collapse identity` for an overview with external arrows, or `hide data` to omit the layer and its links. Remove the directive to restore it. Apply these after declarations and before walkthroughs. `place app X Y` sets the anchor. Move any explicit descendant pins by the same delta to translate the whole layer. Boundaries fit around members. Inside a walkthrough, target containers with `highlight`, `pulse`, `zoom`, `hide` and `show`. Keep targets in the base diagram for dynamic reveals. Flows inside a folded group pulse its boundary.

## Mermaid

For Mermaid flowcharts with automatic layout, use one `linkStyle` line per styled edge. Count from zero in source order. For example, `linkStyle 0 interpolate basis stroke:#1676ce,stroke-width:3px` styles the first edge and `linkStyle 2 interpolate rounded stroke:#7856ce,stroke-dasharray:6 5` styles the third. Keep `linkStyle` separate from diagrams with `%% @place`.

For manual placement, start with a simple Mermaid flowchart. Node centers use SVG units, increasing right and down. Allow room for labels and arrows. Keep the placement comments in the source. Example:

```mermaid
flowchart LR
    A[Review] --> B[Publish]
    style B fill:#dcfce7,stroke:#16a34a,color:#14532d
    %% @place A 100 80
    %% @place B 390 80
```

Placement supports simple boxes, pills and diamonds with plain arrows. For complex diagrams use native direction, ordering, groups or block columns. Use the CLI's diagnostics to resolve unsupported combinations. Raster exports skip external images. Verify the result if using image nodes or non-Latin text.

## Guided walkthroughs

Use `kermode example --syntax kermode "Login walkthrough"` or `kermode example "Login walkthrough"` to inspect working examples. Use Kermode flows or Mermaid flowcharts. Append named walkthroughs after diagram code. In .mmd files prefix **every** walkthrough line with `%% `. Reuse exact node IDs. Reverse flows can reuse an existing edge.

````text
kermode
UI -> Auth
Auth -> DB
Auth -> Audit

walkthrough "Login" {
  step "Submit" {
    description "The interface sends a login request."
    flow UI -> Auth duration 2s
  }
  step "Check and record" {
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
        flow Auth -> DB
        flow DB -> Auth
        pulse Auth duration 1s
      }
      branch "Log" {
        flow Auth -> Audit duration 2s color #008f7a
      }
    }
  }
  step "Reply" {
    flow Auth -> UI
  }
}
````

When a step needs code or logs, put fenced blocks directly in the step alongside its actions. Use a language label for code, `log` for log lines and a matching closing fence. Use longer fences around text containing backticks. Preserve indentation and prefix every line in Mermaid with `%% `, including blank lines. Redact secrets. These are literal examples and do not run or affect timing. Prefer HTML for long snippets. Fixed exports preview up to 18 rows per step including labels and wrapping.

Use a short title and explanation for each step. Keep actions on separate lines. Durations apply per action and default to 2s. Use highlight, pulse, show, hide or zoom with a node ID. Use delay 500ms for timed gaps or wait for an interactive pause. Nested branch blocks are sequential. Parallel groups start their children together. Use wait all, wait any, wait none or wait N inside the parallel header. Outstanding branches keep running after an early join. Use background { … } for independent work, repeat 3 { … } for retries and separate walkthroughs for alternative outcomes.

- Prefer `kermode render login.kmd -o login.html` for offline interactive playback of all scenarios.
- Use `--animated -o demo.svg` for SMIL. Ordinary .svg is static. Use .gif, .mp4 or .pdf for a looping movie, video or step-by-step pages. Movies are limited to three minutes. MP4 requires local FFmpeg with libx264.
- Select a scenario with `--scenario "Login"` and inspect representative snapshots using `--step 2 -o step.png`. Steps start at 1. Verify simultaneous activity during parallel steps and confirm that each response follows its intended return path.

## Interactive scenes in Rust and .NET

Use `kermode example --syntax kermode "Order replay"` as the tested reference. The Rust build runs with `cargo run --locked -- render demo.kmd -o demo.html`. The editor's Import dialog can convert local source files into diagrams. For a headless request, work directly with editable Kermode or Mermaid source and validate the result through the CLI.

Place at most one fenced `scene` block with a JSON object in a step, alongside at least one action. For example, the following step targets an existing edge and two existing walkthrough names.

````text
step "Submit" {
  ```scene
  {"traceId":"T42","request":{"method":"POST","path":"/orders"},"variables":{"attempt":1},"queue":{"Jobs":["42"]},"choices":{"Save":"Saved","Timeout":"Unavailable"}}
  ```
  flow Client -> API
}
````

Use `payload`, `request` and `response` for inspectable JSON. Use `status` for outcomes, `breakpoint` for a boolean pause on entry, and `lines` for a timed list of one-based snippet line numbers. Update variables and replace named queue arrays at each step. Use `"database":{"Orders":{"42":{"state":"paid"}}}` for a row replacement or set the row to null to delete it. State is private to each scenario. Repeat needed variables or trace IDs when branching. Preserve any existing `narration` fence containing a local audio data URI. Redact sensitive payloads and return HTML for interactive behavior. Do not represent a simulated failure or a replay as a real service call.
