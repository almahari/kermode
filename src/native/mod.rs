//! Line-oriented Kermode language. Only an explicit header selects this parser.
mod charts;
mod groups;
mod render;
use crate::Drawing;
use naiad_core::layout::Dir;
use std::collections::BTreeMap;

type Result<T> = std::result::Result<T, String>;

pub fn matches(source: &str) -> bool {
    source
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty() && !l.starts_with("//"))
        .and_then(|l| l.split_whitespace().next())
        == Some("kermode")
}

#[derive(Clone, Copy, PartialEq)]
enum Arrow {
    Solid,
    Dashed,
    Dotted,
    Thick,
    Both,
}
impl Arrow {
    const SYMBOLS: [(&'static str, Self); 6] = [
        ("->", Self::Solid),
        ("=>", Self::Dashed),
        ("-.->", Self::Dotted),
        ("==>", Self::Thick),
        ("<->", Self::Both),
        ("<-->", Self::Both),
    ];
    fn parse(word: &str) -> Option<Self> {
        Self::SYMBOLS
            .iter()
            .find(|(op, _)| *op == word)
            .map(|&(_, kind)| kind)
    }
    fn prefix(text: &str) -> Option<usize> {
        if !text.starts_with(['-', '=', '<']) {
            return None;
        }
        Self::SYMBOLS
            .iter()
            .find(|(op, _)| text.starts_with(op))
            .map(|(op, _)| op.len())
    }
}

// Keep the quotes until parsing so a label can never be interpreted as a keyword.
pub(crate) fn tokens(mut line: &str) -> Result<Vec<&str>> {
    let mut words = vec![];
    loop {
        line = line.trim_start();
        if line.is_empty() || line.starts_with("//") {
            return Ok(words);
        }
        let n = if let Some(s) = line.strip_prefix('"') {
            let mut escaped = false;
            s.char_indices()
                .find(|(_, c)| {
                    if escaped {
                        escaped = false;
                        false
                    } else if *c == '\\' {
                        escaped = true;
                        false
                    } else {
                        *c == '"'
                    }
                })
                .map(|(i, _)| i + 2)
                .ok_or("Unclosed quoted label")?
        } else if let Some(length) = Arrow::prefix(line) {
            length
        } else {
            line.char_indices()
                .find(|&(i, c)| {
                    c.is_whitespace()
                        || c == '"'
                        || line[i..].starts_with("//")
                        || Arrow::prefix(&line[i..]).is_some()
                })
                .map_or(line.len(), |(i, _)| i)
        };
        words.push(&line[..n]);
        line = &line[n..];
    }
}
pub(crate) fn label(s: &str) -> Result<String> {
    let text: String = serde_json::from_str(s)
        .map_err(|_| format!("Expected a double-quoted label, found {s}"))?;
    if text.trim().is_empty()
        || text
            .chars()
            .any(|c| c.is_control() || matches!(c, '\u{fffe}' | '\u{ffff}'))
    {
        return Err("Use a nonempty, single-line label".into());
    }
    Ok(text)
}
fn id(s: &str) -> Result<&str> {
    if !s.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        || !s
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(format!(
            "Invalid ID '{s}'. Use letters, digits, underscores or hyphens"
        ));
    }
    Ok(s)
}
fn coord(s: &str) -> Result<f64> {
    s.parse::<f64>()
        .ok()
        .filter(|x| x.abs() <= 100000.)
        .ok_or_else(|| format!("Expected coordinate between -100000 and 100000, found '{s}'"))
}
pub(crate) fn color(s: &str) -> Result<String> {
    if s.len() != 7 || !s.starts_with('#') || !s[1..].bytes().all(|c| c.is_ascii_hexdigit()) {
        return Err(format!("Expected #RRGGBB, found '{s}'"));
    }
    Ok(s.to_owned())
}

#[derive(Clone, Copy, Default)]
enum Shape {
    #[default]
    Box,
    Pill,
    Diamond,
    Circle,
    Database,
    Hexagon,
    Document,
    Subroutine,
}
impl Shape {
    fn parse(s: &str) -> Option<Self> {
        match s {
            "box" | "node" => Some(Self::Box),
            "pill" => Some(Self::Pill),
            "diamond" => Some(Self::Diamond),
            "circle" => Some(Self::Circle),
            "database" => Some(Self::Database),
            "hexagon" => Some(Self::Hexagon),
            "document" => Some(Self::Document),
            "subroutine" => Some(Self::Subroutine),
            _ => None,
        }
    }
}
#[derive(Default, Clone)]
struct Component {
    shape: Shape,
    fill: Option<String>,
    stroke: Option<String>,
    text: Option<String>,
}
impl Component {
    fn apply(&mut self, mut args: &[&str]) -> Result<()> {
        while let [key, value, rest @ ..] = args {
            match *key {
                "fill" => self.fill = Some(color(value)?),
                "stroke" => self.stroke = Some(color(value)?),
                "text" => self.text = Some(color(value)?),
                _ => {
                    return Err(format!(
                        "Unknown property '{key}'. Use fill, stroke or text"
                    ));
                }
            }
            args = rest;
        }
        if !args.is_empty() {
            return Err(format!("Missing value for '{}'", args[0]));
        }
        Ok(())
    }
}
#[derive(Default)]
struct Node {
    label: String,
    component: Component,
    position: Option<(f64, f64)>,
    defined: bool,
    parent: Option<usize>,
    frame: Option<groups::Frame>,
}
struct Edge {
    from: usize,
    to: usize,
    label: String,
    arrow: Arrow,
}
#[derive(Default)]
struct Graph {
    nodes: Vec<(String, Node)>,
    index: BTreeMap<String, usize>,
    file_links: BTreeMap<String, String>,
    edges: Vec<Edge>,
    frames: Vec<usize>,
    stack: Vec<usize>,
    components: BTreeMap<String, Component>,
    direction: Dir,
    columns: Option<usize>,
    gap: Option<f64>,
    line: Option<String>,
}
impl Graph {
    fn ensure(&mut self, key: &str) -> Result<usize> {
        if let Some(&idx) = self.index.get(key) {
            return Ok(idx);
        }
        let idx = self.nodes.len();
        if idx >= 500 {
            return Err("A flow can have up to 500 nodes".into());
        }
        self.index.insert(id(key)?.into(), idx);
        self.nodes.push((
            key.into(),
            Node {
                label: key.into(),
                parent: self.stack.last().copied(),
                ..Default::default()
            },
        ));
        Ok(idx)
    }
    fn node(&mut self, key: &str) -> Result<&mut Node> {
        let idx = *self.index.get(key).ok_or_else(|| {
            format!("Unknown node '{key}'. Define it before styling or placing it")
        })?;
        Ok(&mut self.nodes[idx].1)
    }
    fn parse(&mut self, t: &[&str], line: usize) -> Result<()> {
        match t {
            [_, op, ..] if Arrow::parse(op).is_some() => {
                let mut from = self.ensure(t[0])?;
                let mut args = &t[1..];
                while let [arrow, key, rest @ ..] = args {
                    let arrow = Arrow::parse(arrow)
                        .ok_or("Expected ->, =>, -.->, ==> or <-> between nodes")?;
                    let to = self.ensure(key)?;
                    args = rest;
                    let text = if let [s, tail @ ..] = rest
                        && s.starts_with('"')
                    {
                        args = tail;
                        label(s)?
                    } else {
                        String::new()
                    };
                    if self.edges.len() >= 1000 {
                        return Err("A flow can have up to 1000 edges".into());
                    }
                    self.edges.push(Edge {
                        from,
                        to,
                        label: text,
                        arrow,
                    });
                    from = to;
                }
                if !args.is_empty() {
                    return Err("Expected a node after the arrow or a quoted edge label".into());
                }
            }
            [kind @ ("group" | "layer"), key, args @ .., "{"] => {
                self.open_frame(kind, key, args, line)?
            }
            ["}"] => {
                self.stack.pop().ok_or("Unexpected closing brace")?;
            }
            [op @ ("collapse" | "hide"), key] if !self.components.contains_key(*op) => {
                let f = self
                    .node(key)?
                    .frame
                    .as_mut()
                    .ok_or("Expected a group or layer ID")?;
                if *op == "collapse" {
                    f.collapsed = true
                } else {
                    f.hidden = true
                }
            }
            ["layout", "grid", cols] => {
                self.columns = Some(
                    cols.parse()
                        .ok()
                        .filter(|v| (1..=500).contains(v))
                        .ok_or("Expected 1–500 columns")?,
                );
            }
            ["layout", way] => {
                self.columns = None;
                self.direction = match *way {
                    "down" => Dir::TB,
                    "up" => Dir::BT,
                    "left" => Dir::RL,
                    "right" => Dir::LR,
                    _ => return Err("Choose down, up, left, right or grid N".into()),
                }
            }
            ["gap", v] => {
                self.gap = Some(
                    v.parse()
                        .ok()
                        .filter(|v| (10.0..=1000.).contains(v))
                        .ok_or("Expected gap between 10 and 1000")?,
                )
            }
            ["links", v] => self.line = Some(color(v)?),
            ["click", key, path] if !self.components.contains_key("click") => {
                self.node(key)?;
                self.file_links.insert(key.to_string(), label(path)?);
            }
            ["place", key, x, y] => self.node(key)?.position = Some((coord(x)?, coord(y)?)),
            ["style", key, args @ ..] if !args.is_empty() => {
                self.node(key)?.component.apply(args)?
            }
            ["component", name, shape, args @ ..] => {
                id(name)?;
                // These three names were valid custom components before becoming built-ins.
                if (Shape::parse(name).is_some()
                    && !matches!(*name, "document" | "hexagon" | "subroutine"))
                    || matches!(
                        *name,
                        "layout" | "component" | "style" | "place" | "gap" | "links"
                    )
                    || self.components.contains_key(*name)
                {
                    return Err(format!("Component name '{name}' is already in use"));
                }
                let mut component = Component {
                    shape: Shape::parse(shape)
                        .ok_or("Choose box, pill, diamond, circle, database, document, hexagon or subroutine")?,
                    ..Default::default()
                };
                component.apply(args)?;
                self.components.insert(name.to_string(), component);
            }
            [kind, key, args @ ..] => {
                let mut component = if let Some(custom) = self.components.get(*kind) {
                    custom.clone()
                } else {
                    Component {
                        shape: Shape::parse(kind).ok_or_else(|| {
                            format!("Unknown shape, component or incomplete instruction '{kind}'")
                        })?,
                        ..Default::default()
                    }
                };
                let (text, args) = match args {
                    [s, rest @ ..] if s.starts_with('"') => (label(s)?, rest),
                    _ => (key.to_string(), args),
                };
                component.apply(args)?;
                let i = self.ensure(key)?;
                let node = &mut self.nodes[i].1;
                if node.defined {
                    return Err(format!("Duplicate node '{key}'"));
                }
                // A style override may follow an implicit edge before this declaration.
                component.fill = node.component.fill.take().or(component.fill);
                component.stroke = node.component.stroke.take().or(component.stroke);
                component.text = node.component.text.take().or(component.text);
                node.component = component;
                node.label = text;
                node.defined = true;
                node.parent = self.stack.last().copied();
            }
            _ => {
                return Err(
                    "Expected a shape, component, layout, style, place or connection".into(),
                );
            }
        }
        Ok(())
    }
}
pub fn draw(source: &str, theme: &str) -> Result<Drawing> {
    let mut lines = Vec::new();
    for (n, line) in source.lines().enumerate() {
        let words = tokens(line).map_err(|e| format!("Line {}: {e}", n + 1))?;
        if !words.is_empty() {
            lines.push((n + 1, words))
        }
    }
    let Some(((number, header), body)) = lines.split_first() else {
        return Err("Missing kermode header".into());
    };
    match header.as_slice() {
        ["kermode"] | ["kermode", "flow"] => {
            let mut graph = Graph::default();
            for (line, t) in body {
                graph
                    .parse(t, *line)
                    .map_err(|e| format!("Line {line}: {e}"))?;
            }
            if let Some(&i) = graph.stack.last() {
                return Err(format!(
                    "Line {}: missing closing brace for '{}'",
                    graph.nodes[i].1.frame.as_ref().unwrap().line,
                    graph.nodes[i].0
                ));
            }
            if graph.nodes.is_empty() {
                return Err("Add a node or a connection, e.g. Start -> Finish".into());
            }
            render::draw(graph, theme)
        }
        [
            "kermode",
            kind @ ("sequence" | "pie" | "timeline" | "bar" | "line"),
        ] => charts::draw(kind, body, theme),
        _ => Err(format!(
            "Line {number}: Choose kermode flow, sequence, pie, timeline, bar or line"
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{EXAMPLES, NATIVE_EXAMPLES, draw, themes};

    #[test]
    fn native_examples_export_in_every_format() {
        let catalog: serde_json::Value = serde_json::from_str(&NATIVE_EXAMPLES).unwrap();
        for (name, example) in catalog.as_object().unwrap() {
            let src = example.as_str().unwrap();
            assert!(matches(src));
            let mut d = draw(src, "bloom").unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(d.warnings.is_empty(), "{name}: {:?}", d.warnings);
            let svg = roxmltree::Document::parse(&d.svg).unwrap();
            assert!(svg.descendants().any(|n| n.has_tag_name("text")));
            assert!(d.encode("png", 0.5).unwrap().starts_with(b"\x89PNG"));
            assert!(d.encode("jpg", 0.5).unwrap().starts_with(b"\xff\xd8\xff"));
        }
    }
    #[test]
    fn grouped_flows_preserve_source_ids_and_filter_hidden_descendants() {
        let catalog: serde_json::Value = serde_json::from_str(&NATIVE_EXAMPLES).unwrap();
        let base = catalog["Groups and layers"].as_str().unwrap();
        let scene = draw(base, "bloom").unwrap().scene;
        assert_eq!(scene.groups.len(), 4);
        assert_eq!(scene.groups[2].depth, 1);
        assert_eq!(scene.nodes["storage"][2], scene.nodes["web"][2]);
        assert!(scene.nodes["storage"][1] > scene.nodes["services"][1]);
        let columns = draw(&base.replace("layout down", "layout right"), "dark")
            .unwrap()
            .scene;
        assert_eq!(columns.nodes["storage"][3], columns.nodes["web"][3]);
        assert!(columns.nodes["storage"][0] > columns.nodes["services"][0]);
        let fold = format!("{base}\ncollapse services\n");
        let tour = "walkthrough \"Access\" {\nstep 1 {\nflow ui -> auth\nflow auth -> token\n}\n}";
        let d = draw(&(fold.clone() + tour), "bloom").unwrap();
        assert!(!d.scene.nodes.contains_key("auth"));
        assert_eq!(d.scene.edges[0].1, "auth");
        assert!(!d.scene.edges[0].2.is_empty());
        assert!(d.scene.edges[1].2.is_empty());
        assert_eq!(d.tours[0].events[0].to, "services");
        assert_eq!(d.tours[0].events[1].action, "pulse");
        let hidden = draw(&(fold + "hide identity\n" + tour), "bloom").unwrap();
        assert!(hidden.scene.edges.iter().all(|e| e.2.is_empty()));
        assert!(hidden.tours[0].events.is_empty());
        assert_eq!(hidden.tours[0].duration, d.tours[0].duration);
        for body in [
            "group g {",
            "}",
            "group g {\nlayer x {\n}\n}",
            "box g\ncollapse g",
            "box g\ngroup g {\n}",
        ] {
            assert!(
                draw(&format!("kermode\n{body}"), "bloom").is_err(),
                "{body}"
            );
        }
    }
    #[test]
    fn mermaid_dispatch_is_unchanged() {
        let catalog: serde_json::Value = serde_json::from_str(EXAMPLES).unwrap();
        for example in catalog.as_object().unwrap().values() {
            assert!(!matches(example.as_str().unwrap()));
        }
        let src = "%% kermode\nflowchart TD\n kermode --> B";
        assert_eq!(
            draw(src, "bloom").unwrap().svg,
            crate::mermaid(src, "bloom").unwrap().svg
        );
    }
    #[test]
    fn project_links_are_metadata() {
        let src = "kermode\nA -> B\nclick A \"../Docs/First steps.md#setup\"";
        let drawing = draw(src, "bloom").unwrap();
        assert_eq!(
            drawing.scene.file_links["A"],
            "../Docs/First steps.md#setup"
        );
        assert!(!drawing.svg.contains("First steps"));
        assert!(draw("kermode\nA -> B\nclick C \"Guide.md\"", "bloom").is_err());
        let custom = draw(
            "kermode\ncomponent click box\nclick A \"Old label\"",
            "bloom",
        )
        .unwrap();
        assert!(custom.scene.file_links.is_empty());
    }
    #[test]
    fn flow_components_and_labels() {
        let src = r#"// My diagram
kermode
component service pill stroke #ef1234
service api "A & B // <tag>"
service queue "Queue"
api->queue "sends \"jobs\"" => db
database db "Data"
style queue fill #abcdef
place api -25 40"#;
        for theme in themes() {
            let svg = draw(src, theme).unwrap().svg;
            assert!(!svg.contains("var("));
            let doc = roxmltree::Document::parse(&svg).unwrap();
            let node = |id: &str| {
                doc.descendants()
                    .find(|n| n.attribute("data-id") == Some(id))
                    .unwrap()
            };
            assert_eq!(
                node("api").attribute("transform"),
                Some("translate(-25,40)")
            );
            for id in ["api", "queue"] {
                assert_eq!(node(id).attribute("stroke"), Some("#ef1234"))
            }
            assert_eq!(node("queue").attribute("fill"), Some("#abcdef"));
            assert_eq!(
                node("api").last_element_child().unwrap().text(),
                Some("A & B // <tag>")
            );
            assert!(svg.contains("stroke-dasharray") && svg.contains("sends \"jobs\""));
        }
    }
    #[test]
    fn native_symbols_and_reverse_playback() {
        let source = r#"kermode
component page document
page A "Order"
hexagon B
subroutine C
A-.->B "==>"==>C<->D // <--> stays in the comment
place A 0 0
place B 0 180
place C 220 340
place D 420 300
walkthrough "Demo" {
  step 1 { flow D -> C }
}"#;
        let d = draw(source, "bloom").unwrap();
        assert_eq!(d.scene.edges.len(), 3);
        assert_eq!(d.scene.nodes["A"][3], 64.);
        assert!(d.scene.edges[0].2.starts_with("M0 26"));
        assert_eq!(d.scene.nodes["B"][3], 60.);
        assert_eq!(d.scene.nodes["C"][3], 54.);
        assert!(d.svg.contains(r#"stroke-dasharray="0.1 5""#));
        assert!(d.svg.contains(r#"stroke-width="4""#));
        assert!(d.svg.contains(r#"marker-start="url(#arrow)""#));
        assert!(d.tours[0].events[0].reverse);
        let legacy = draw(
            "kermode\ncomponent document circle\ndocument A\nA<-->B",
            "dark",
        )
        .unwrap();
        assert!(legacy.svg.contains("<circle") && legacy.svg.contains("marker-start"));
        for invalid in ["A -.->", "A ==>", "A <->"] {
            assert!(draw(&format!("kermode\n{invalid}"), "bloom").is_err());
        }
    }
    #[test]
    fn malformed_lines_report_locations() {
        for bad in [
            "a ->",
            "layout grid 0",
            "place a NaN 4",
            "diamond a \"unfinished",
            "style a fill red",
            "box <bad>",
            "component a circle fill #12",
            "place typo 7 10",
            "box a \"again\"",
        ] {
            let err = draw(&format!("kermode flow\nbox a\n{bad}"), "bloom")
                .err()
                .unwrap();
            assert!(err.contains("Line 3"), "{bad}: {err}");
        }
        assert!(draw("kermode pie\n\"Lost\" -2", "bloom").is_err());
    }
    #[test]
    fn coordinates_obey_layout() {
        for layout in ["up", "down", "left", "right", "grid 2"] {
            let svg = draw(&format!("kermode\nlayout {layout}\nA->B->C"), "bloom")
                .unwrap()
                .svg;
            let doc = roxmltree::Document::parse(&svg).unwrap();
            let pos = |id: &str| {
                let transform = doc
                    .descendants()
                    .find(|n| n.attribute("data-id") == Some(id))
                    .unwrap()
                    .attribute("transform")
                    .unwrap();
                let (x, y) = transform[10..transform.len() - 1].split_once(',').unwrap();
                (x.parse::<f64>().unwrap(), y.parse::<f64>().unwrap())
            };
            let (a, b, c) = (pos("A"), pos("B"), pos("C"));
            assert!(
                match layout {
                    "up" => a.1 > b.1,
                    "down" => a.1 < b.1,
                    "left" => a.0 > b.0,
                    "right" => a.0 < b.0,
                    _ => a.1 == b.1 && a.0 == c.0 && a.1 < c.1,
                },
                "{layout} {a:?} {b:?}"
            );
        }
    }
}
