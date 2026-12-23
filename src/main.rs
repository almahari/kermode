mod export;
mod flow;
mod native;
mod routing;
mod server;
mod server_files;
mod walk;

use clap::{Parser, Subcommand};
use naiad::{ImageFormat, Options, RasterOptions};
use serde_json::{Value, json};
use std::{
    fs,
    io::{self, Read, Write},
    path::PathBuf,
    process::ExitCode,
};

// The shared catalog also contains a flow that needs the .NET arrow parser.
static NATIVE_EXAMPLES: std::sync::LazyLock<String> = std::sync::LazyLock::new(|| {
    let mut catalog: Value = serde_json::from_str(include_str!("../ui/kermode.json")).unwrap();
    catalog.as_object_mut().unwrap().remove("Mixed arrows");
    catalog.to_string()
});
const EXAMPLES: &str = include_str!("../ui/examples.json");

#[derive(Parser)]
#[command(
    version,
    about = "Kermode diagram editor. Run without arguments to open the editor."
)]
struct Cli {
    #[command(subcommand)]
    action: Option<Action>,
}
#[derive(Subcommand)]
enum Action {
    /// Open the local diagram editor
    Serve {
        #[arg(long, default_value_t = 4317)]
        port: u16,
        #[arg(long)]
        no_open: bool,
        /// Folder for source diagrams on the Files page
        #[arg(long, default_value = "diagrams")]
        diagrams_dir: PathBuf,
    },
    /// Render a Kermode or Mermaid file or stdin (-) without opening the editor
    Render {
        #[arg(default_value = "-")]
        input: PathBuf,
        /// Walkthrough name for a single-scenario export
        #[arg(long)]
        scenario: Option<String>,
        /// One-based walkthrough step for a static image
        #[arg(long)]
        step: Option<usize>,
        /// Embed animation in SVG
        #[arg(long)]
        animated: bool,
        /// Destination (svg, png, jpg, html, gif, mp4 or pdf). Defaults to SVG on stdout
        #[arg(short, long)]
        output: Option<PathBuf>,
        #[arg(long, default_value = "bloom")]
        theme: String,
        /// Raster resolution multiplier (0.1 to 8)
        #[arg(long, default_value_t = 2.)]
        scale: f64,
    },
    /// List available examples or print the source for one
    Example {
        name: Option<String>,
        /// Template language. Render auto-detects the language from the source.
        #[arg(long,default_value="mermaid",value_parser=["mermaid","kermode"])]
        syntax: String,
    },
    /// List available themes
    Themes,
}

fn themes() -> Vec<&'static str> {
    let mut result = vec!["bloom"];
    result.extend_from_slice(naiad::THEME_NAMES);
    result
}

struct Drawing {
    svg: String,
    warnings: Vec<String>,
    kind: &'static str,
    background: Option<&'static str>,
    placeable: bool,
    scene: walk::Scene,
    tours: Vec<walk::Tour>,
}

fn draw(source: &str, theme: &str) -> Result<Drawing, String> {
    if !themes().contains(&theme) {
        return Err(format!("Unknown theme '{theme}'. Try kermode themes."));
    }
    let source = source.trim_start_matches('\u{feff}');
    let (diagram, tail, first) = walk::split(source);
    let mut d = if native::matches(diagram) {
        native::draw(diagram, theme)?
    } else {
        mermaid(diagram, theme)?
    };
    if d.kind == "flowchart" {
        d.scene.read_nodes(&d.svg)?;
    }
    if !tail.is_empty() {
        if d.kind != "flowchart" {
            return Err("Walkthroughs need a Kermode flow or Mermaid flowchart.".into());
        }
        d.tours = walk::compile(tail, first, &d.scene)?;
    }
    Ok(d)
}

fn mermaid(source: &str, theme: &str) -> Result<Drawing, String> {
    let kind =
        naiad::detect(source).ok_or("Start with kermode or a Mermaid type such as flowchart TD")?;
    let mut options = Options::default();
    let bloom = theme == "bloom";
    if !bloom {
        options.theme = Some(json!(theme));
    } else if kind != "flowchart" {
        options.theme_variables = Some(
            json!({"primaryColor":"#eee8ff","primaryBorderColor":"#8657eb","lineColor":"#63667d","pie1":"#9b78ef","pie2":"#57c6aa","pie3":"#ffc469","pie4":"#f98799"}),
        );
    }
    let rendered =
        naiad::render_flat_svg_with_warnings(source, &options).map_err(|e| e.to_string())?;
    let mut svg = rendered.svg;
    let mut scene = walk::Scene::default();
    if kind == "flowchart" {
        scene.read_links(&svg)?;
    }
    let placements = flow::placements(source)?;
    let custom = (kind == "flowchart")
        .then(|| flow::layout(&svg, source, &placements, bloom))
        .flatten();
    let placeable = custom.is_some();
    if let Some(custom) = custom {
        if bloom || !placements.is_empty() {
            scene.custom_paths(&custom)?;
            svg = custom;
        }
    } else if !placements.is_empty() {
        return Err("Check the node ID. Manual placement needs a simple flowchart with boxes, pills or decisions and --> arrows".into());
    }
    let background = theme.contains("dark").then_some("#191c2b");
    if let Some(bg) = background
        && let Some(i) = svg.find('>')
    {
        let doc = roxmltree::Document::parse(&svg).map_err(|e| e.to_string())?;
        let mut view = doc
            .root_element()
            .attribute("viewBox")
            .unwrap_or("")
            .split_whitespace();
        let x = view.next().unwrap_or("0");
        let y = view.next().unwrap_or("0");
        svg.insert_str(
            i + 1,
            &format!(r#"<rect x="{x}" y="{y}" width="100%" height="100%" fill="{bg}"/>"#),
        );
    }
    Ok(Drawing {
        svg,
        kind,
        background,
        placeable,
        scene,
        tours: vec![],
        warnings: rendered.warnings.into_iter().map(|w| w.message).collect(),
    })
}

impl Drawing {
    fn encode(&mut self, ext: &str, scale: f64) -> Result<Vec<u8>, String> {
        if ext == "svg" {
            return Ok(self.svg.as_bytes().to_vec());
        }
        let format = ImageFormat::from_name(ext).ok_or("Choose .svg, .png, .jpg or .jpeg")?;
        if !(0.1..=8.).contains(&scale) {
            return Err("Scale must be between 0.1 and 8".into());
        }
        let mut warnings = vec![];
        let image = naiad_raster::rasterize(
            &self.svg,
            format,
            &RasterOptions {
                scale,
                ..Default::default()
            },
            &[],
            &mut warnings,
        )
        .map_err(|e| e.to_string())?;
        self.warnings
            .extend(warnings.into_iter().map(|w| w.message));
        Ok(image.data)
    }
}

fn run() -> Result<(), Box<dyn std::error::Error>> {
    match Cli::parse().action.unwrap_or(Action::Serve {
        port: 4317,
        no_open: false,
        diagrams_dir: "diagrams".into(),
    }) {
        Action::Serve {
            port,
            no_open,
            diagrams_dir,
        } => server::start(port, no_open, diagrams_dir)?,
        Action::Themes => println!("{}", themes().join("\n")),
        Action::Example { name, syntax } => {
            let catalog: Value = serde_json::from_str(if syntax == "kermode" {
                &NATIVE_EXAMPLES
            } else {
                EXAMPLES
            })?;
            for (key, value) in catalog.as_object().unwrap() {
                match &name {
                    None => println!("{key}"),
                    Some(n) if n.eq_ignore_ascii_case(key) => {
                        println!("{}", value.as_str().unwrap());
                        return Ok(());
                    }
                    _ => (),
                }
            }
            if name.is_some() {
                return Err(format!(
                    "Unknown diagram. Run kermode example --syntax {syntax} for a list."
                )
                .into());
            }
        }
        Action::Render {
            input,
            output,
            theme,
            scale,
            scenario,
            step,
            animated,
        } => {
            let mut source = String::new();
            if input.as_os_str() == "-" {
                io::stdin().read_to_string(&mut source)?;
            } else {
                source = fs::read_to_string(&input)?;
            }
            let ext = output
                .as_ref()
                .map_or("svg", |p| {
                    p.extension().and_then(|s| s.to_str()).unwrap_or("")
                })
                .to_lowercase();
            let mut drawing = draw(source.trim_start_matches('\u{feff}'), &theme)?;
            let index = if let Some(name) = scenario {
                drawing
                    .tours
                    .iter()
                    .position(|t| t.name == name)
                    .ok_or("Unknown walkthrough")?
            } else {
                0
            };
            let step = step
                .map(|n| n.checked_sub(1).ok_or("Step numbering starts at 1"))
                .transpose()?;
            let ext = if animated {
                if ext != "svg" || step.is_some() {
                    return Err("--animated needs SVG without --step".into());
                }
                "animated"
            } else {
                &ext
            };
            let bytes = drawing.export(ext, scale, index, step)?;
            for w in drawing.warnings {
                eprintln!("Warning: {w}")
            }
            if let Some(file) = output {
                if file.exists()
                    && input.exists()
                    && input.canonicalize()? == file.canonicalize()?
                {
                    return Err("Choose an output separate from your source".into());
                }
                fs::write(file, bytes)?;
            } else {
                io::stdout().write_all(&bytes)?
            }
        }
    }
    Ok(())
}
fn main() -> ExitCode {
    match run() {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("kermode: {e}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;
    #[test]
    fn catalog_covers_all_detectors_and_renders() {
        let catalog: Value = serde_json::from_str(EXAMPLES).unwrap();
        let mut kinds = BTreeSet::new();
        for (name, v) in catalog.as_object().unwrap() {
            let source = v.as_str().unwrap();
            let mut drawing = draw(source, "bloom").unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(
                drawing.warnings.is_empty(),
                "{name}: {:?}",
                drawing.warnings
            );
            kinds.insert(drawing.kind);
            let doc =
                roxmltree::Document::parse(&drawing.svg).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(doc.root_element().has_tag_name("svg"));
            assert!(
                doc.descendants()
                    .any(|n| n.has_tag_name("text") || n.has_tag_name("path")),
                "{name}"
            );
            for (ext, magic) in [("png", &b"\x89PNG"[..]), ("jpg", &b"\xff\xd8\xff"[..])] {
                let bytes = drawing
                    .encode(ext, 0.5)
                    .unwrap_or_else(|e| panic!("{name} {ext}: {e}"));
                assert!(bytes.starts_with(magic), "{name} {ext}");
            }
        }
        for d in naiad::DIAGRAMS {
            assert!(d.supported() && kinds.contains(d.id), "{}", d.id);
        }
    }
    #[test]
    fn themes_and_styles() {
        let src = "flowchart TD\n A[Start] --> B[End]";
        for theme in themes() {
            let drawing = draw(src, theme).unwrap();
            let catalog: Value = serde_json::from_str(EXAMPLES).unwrap();
            let pinned = format!(
                "{}\n    %% @place A 166 24",
                catalog["Flowchart"].as_str().unwrap()
            );
            let styled = draw(&pinned, theme).unwrap();
            assert!(styled.svg.contains("translate(166,24)"), "{theme}");
            roxmltree::Document::parse(&drawing.svg).unwrap();
            assert!(drawing.warnings.is_empty(), "{theme}");
        }
        let svg = draw(
            &format!(
                "{src}\n style B fill:#123456,stroke:#abcdef,color:#ffffff\n %% @place B 310 400"
            ),
            "bloom",
        )
        .unwrap()
        .svg;
        assert!(
            svg.contains("translate(310,400)")
                && svg.contains("#123456")
                && svg.contains("#abcdef")
        );
        assert_ne!(
            draw(src, "forest").unwrap().svg,
            draw(src, "dark").unwrap().svg
        );
    }
    #[test]
    fn route_around_pinned_nodes() {
        for source in [
            "kermode\nA -> B \"via\"\nbox C\nplace A 0 0\nplace B 500 0\nplace C 250 0",
            "flowchart LR\nA -->|via| B\nC[block]\n%% @place A 0 0\n%% @place B 500 0\n%% @place C 250 0",
        ] {
            let drawing = draw(source, "bloom").unwrap();
            let path = &drawing.scene.edges[0].2;
            assert_eq!(path.matches('L').count(), 3, "{path}");
            assert!(drawing.svg.contains(path) && drawing.svg.contains("via"));
            let clear = draw(&source.replace("250 0", "250 200"), "bloom").unwrap();
            assert!(clear.scene.edges[0].2.matches('L').count() < 2);
        }
    }

    #[test]
    fn errors_and_native_fallback() {
        assert!(draw("not a diagram", "bloom").is_err());
        assert!(draw("pie", "invalid").is_err());
        assert!(draw("flowchart TD\n A --> B\n %% @place A NaN 1", "bloom").is_err());
        let s = draw("flowchart TD\n subgraph Demo\n A --> B\n end", "bloom")
            .unwrap()
            .svg;
        assert!(s.contains("Demo"));
    }
}
