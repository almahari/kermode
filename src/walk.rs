//! Compile source blocks to absolute millisecond intervals. Joining a parallel group
//! advances the caller's clock without cutting off activity in unfinished branches.
use crate::native::{color, label, tokens};
use kurbo::{BezPath, Shape};
use serde::Serialize;
use std::collections::BTreeMap;
type Result<T> = std::result::Result<T, String>;

#[derive(Serialize)]
pub struct Group {
    pub id: String,
    pub label: String,
    pub kind: &'static str,
    pub depth: usize,
    pub collapsed: bool,
    pub hidden: bool,
    pub anchor: [f64; 2],
    pub members: Vec<String>,
}
#[derive(Default, Serialize)]
pub struct Scene {
    pub nodes: BTreeMap<String, [f64; 4]>,
    pub edges: Vec<(String, String, String)>,
    #[serde(rename = "fileLinks", skip_serializing_if = "BTreeMap::is_empty")]
    pub file_links: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub groups: Vec<Group>,
}
impl Scene {
    fn target(&self, id: &str) -> Result<Option<String>> {
        if id.is_empty() || self.nodes.contains_key(id) {
            return Ok(Some(id.into()));
        }
        // An explicitly hidden subtree stays hidden even inside a folded parent.
        let mut folded = None;
        for g in &self.groups {
            if (g.hidden || g.collapsed) && (g.id == id || g.members.iter().any(|v| v == id)) {
                if g.hidden {
                    return Ok(None);
                }
                folded.get_or_insert_with(|| g.id.clone());
            }
        }
        folded
            .map(Some)
            .ok_or_else(|| format!("Unknown node '{id}'"))
    }
    // The Mermaid renderer labels routes before the optional Bloom presentation pass.
    pub fn read_links(&mut self, svg: &str) -> Result<()> {
        let doc = roxmltree::Document::parse(svg).map_err(|e| e.to_string())?;
        for n in doc.descendants().filter(|n| n.has_tag_name("g")) {
            if let Some((a, b)) = n
                .attribute("data-ast")
                .and_then(|s| s.strip_prefix("e:"))
                .and_then(|s| s.split_once('>'))
                && let Some(d) = n.first_element_child().and_then(|p| p.attribute("d"))
            {
                self.edges.push((a.into(), b.into(), d.into()));
            }
        }
        Ok(())
    }
    pub fn custom_paths(&mut self, svg: &str) -> Result<()> {
        let doc = roxmltree::Document::parse(svg).map_err(|e| e.to_string())?;
        for (edge, p) in self
            .edges
            .iter_mut()
            .zip(doc.descendants().filter(|p| p.has_attribute("marker-end")))
        {
            edge.2 = p.attribute("d").unwrap_or_default().into();
        }
        Ok(())
    }
    pub fn read_nodes(&mut self, svg: &str) -> Result<()> {
        let doc = roxmltree::Document::parse(svg).map_err(|e| e.to_string())?;
        for n in doc.descendants().filter(|n| n.has_tag_name("g")) {
            let Some(id) = n.attribute("data-id") else {
                continue;
            };
            if n.attribute("class")
                .is_some_and(|s| !s.split_whitespace().any(|v| v == "node"))
            {
                continue;
            }
            let Some((x, y)) = n
                .attribute("transform")
                .and_then(|s| s.strip_prefix("translate("))
                .and_then(|s| s.strip_suffix(')'))
                .and_then(|s| s.split_once(','))
            else {
                continue;
            };
            let Some(shape) = n.first_element_child() else {
                continue;
            };
            let attr = |key: &str| {
                shape
                    .attribute(key)
                    .and_then(|s| s.parse::<f64>().ok())
                    .unwrap_or(0.)
            };
            let (w, h) = match shape.tag_name().name() {
                "rect" => (attr("width"), attr("height")),
                "circle" => (2. * attr("r"), 2. * attr("r")),
                "ellipse" => (2. * attr("rx"), 2. * attr("ry")),
                "path" => BezPath::from_svg(shape.attribute("d").unwrap_or(""))
                    .map(|p| {
                        let r = p.bounding_box();
                        (r.width(), r.height())
                    })
                    .unwrap_or_default(),
                "polygon" => shape
                    .attribute("points")
                    .unwrap_or("")
                    .split_whitespace()
                    .filter_map(|s| s.split_once(','))
                    .fold((0_f64, 0_f64), |(w, h), (x, y)| {
                        (
                            w.max(2. * x.parse::<f64>().unwrap_or_default().abs()),
                            h.max(2. * y.parse::<f64>().unwrap_or_default().abs()),
                        )
                    }),
                _ => (0., 0.),
            };
            if let (Ok(x), Ok(y)) = (x.parse::<f64>(), y.parse::<f64>()) {
                self.nodes.insert(
                    id.into(),
                    [
                        x,
                        y,
                        if w > 0. { w } else { 130. },
                        if h > 0. { h } else { 50. },
                    ],
                );
            }
        }
        Ok(())
    }
}

#[derive(Serialize, Debug)]
pub struct Tour {
    pub name: String,
    pub first: usize,
    pub last: usize,
    pub steps: Vec<Step>,
    pub events: Vec<Event>,
    pub duration: u64,
    pub pauses: Vec<u64>,
}
#[derive(Serialize, Debug)]
pub struct Step {
    pub first: usize,
    pub last: usize,
    pub start: u64,
    pub end: u64,
    pub title: String,
    pub description: String,
    pub snippets: Vec<Snippet>,
    pub branches: Vec<Branch>,
}
#[derive(Serialize, Debug)]
pub struct Branch {
    pub id: usize,
    pub parent: usize,
    pub name: String,
    pub description: String,
    pub color: String,
}
#[derive(Serialize, Debug)]
pub struct Snippet {
    pub first: usize,
    pub last: usize,
    pub language: String,
    pub text: String,
}
#[derive(Serialize, Debug)]
pub struct Event {
    pub action: String,
    pub from: String,
    pub to: String,
    pub start: u64,
    pub end: u64,
    pub color: String,
    pub description: String,
    pub branch: String,
    #[serde(rename = "branchId")]
    pub branch_id: usize,
    pub edge: Option<usize>,
    pub reverse: bool,
}
pub fn split(source: &str) -> (&str, &str, usize) {
    let mut offset = 0;
    for (i, line) in source.split_inclusive('\n').enumerate() {
        let s = clean(line);
        if s.starts_with("walkthrough ") && s["walkthrough ".len()..].trim_start().starts_with('"')
        {
            return (&source[..offset], &source[offset..], i + 1);
        }
        offset += line.len();
    }
    (source, "", 0)
}
fn clean(s: &str) -> &str {
    s.trim().strip_prefix("%%").unwrap_or(s.trim()).trim()
}
struct Block<'a> {
    first: usize,
    last: usize,
    head: Vec<&'a str>,
    body: Vec<Block<'a>>,
    snippets: Vec<Snippet>,
}
// Strip only the Mermaid comment marker. Inside fences, spaces and %% are data.
fn literal_line(line: &str, commented: bool) -> &str {
    if commented && let Some(rest) = line.trim_start().strip_prefix("%%") {
        return rest.strip_prefix(' ').unwrap_or(rest);
    }
    line
}

fn snippet<'a>(
    opening: &str,
    first: usize,
    lines: &mut impl Iterator<Item = (usize, &'a str)>,
    commented: bool,
) -> Result<Snippet> {
    let start = opening.trim_start();
    let indent = &opening[..opening.len() - start.len()];
    let suffix = start.trim_start_matches('`');
    let fence = &start[..start.len() - suffix.len()];
    let language = suffix.trim();
    if language.len() > 32
        || !language
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_+#.-".contains(c))
    {
        return Err(format!(
            "Line {first}: use a short language name like sql, log or rust after the fence"
        ));
    }
    let mut body = Vec::new();
    for (last, line) in lines {
        let raw = literal_line(line, commented);
        if raw.trim() == fence {
            let text = body.join("\n");
            if text.trim().is_empty() {
                return Err(format!("Line {first}: add code or logs between the fences"));
            }
            return Ok(Snippet {
                first,
                last,
                language: language.to_owned(),
                text,
            });
        }
        if raw
            .chars()
            .any(|c| (c < ' ' && c != '\t') || matches!(c, '\u{fffe}' | '\u{ffff}'))
        {
            return Err(format!(
                "Line {last}: remove control characters from the snippet"
            ));
        }
        body.push(raw.strip_prefix(indent).unwrap_or(raw));
    }
    Err(format!("Line {first}: missing closing {fence} for snippet"))
}

fn parse(src: &str, first: usize) -> Result<Vec<Block<'_>>> {
    let mut stack = vec![Block {
        first,
        last: first,
        head: vec![],
        body: vec![],
        snippets: vec![],
    }];
    let commented = src.trim_start().starts_with("%%");
    let mut lines = (first..).zip(src.lines());
    while let Some((n, line)) = lines.next() {
        let raw = literal_line(line, commented);
        if raw.trim_start().starts_with("```") {
            let parent = stack.last_mut().unwrap();
            if parent.head.first() != Some(&"step") {
                return Err(format!("Line {n}: put code or logs directly inside a step"));
            }
            parent
                .snippets
                .push(snippet(raw, n, &mut lines, commented)?);
            continue;
        }
        let t = tokens(clean(line)).map_err(|e| format!("Line {n}: {e}"))?;
        let mut head = vec![];
        for word in t.into_iter().chain([""]) {
            if !matches!(word, "{" | "}" | "") {
                head.push(word);
                continue;
            }
            if !head.is_empty() {
                let block = Block {
                    first: n,
                    last: n,
                    head: std::mem::take(&mut head),
                    body: vec![],
                    snippets: vec![],
                };
                if word == "{" {
                    if stack.len() > 24 {
                        return Err(format!("Line {n}: too many nested blocks"));
                    }
                    stack.push(block);
                } else {
                    stack.last_mut().unwrap().body.push(block)
                }
            } else if word == "{" {
                return Err(format!("Line {n}: unexpected opening brace"));
            }
            if word == "}" {
                if stack.len() == 1 {
                    return Err(format!("Line {n}: unexpected closing brace"));
                }
                let mut b = stack.pop().unwrap();
                b.last = n;
                stack.last_mut().unwrap().body.push(b)
            }
        }
    }
    let root = stack.pop().unwrap();
    if !stack.is_empty() {
        return Err(format!("Line {}: missing closing brace", root.first));
    }
    Ok(root.body)
}
fn time(s: &str) -> Result<u64> {
    let (number, factor) = if let Some(v) = s.strip_suffix("ms") {
        (v, 1.)
    } else {
        (
            s.strip_suffix('s')
                .ok_or("Use a duration like 2s or 500ms")?,
            1000.,
        )
    };
    number
        .parse::<f64>()
        .ok()
        .map(|v| v * factor)
        .filter(|v| (1.0..=3600000.).contains(v))
        .map(|v| v.round() as u64)
        .ok_or("Duration must be 1ms to 1h".into())
}
#[derive(Clone, Default)]
struct Settings {
    duration: u64,
    color: String,
    branch: String,
    branch_id: usize,
    description: String,
    title: String,
}
impl Settings {
    fn set(&mut self, key: &str, s: &str) -> Result<()> {
        match key {
            "duration" => self.duration = time(s)?,
            "color" => self.color = color(s)?,
            "description" => self.description = label(s)?,
            "title" => self.title = label(s)?,
            _ => return Err(format!("Unknown setting '{key}'")),
        }
        Ok(())
    }
    fn read(&mut self, b: &Block) -> Result<()> {
        for line in &b.body {
            if line.property() {
                let [key, v] = line.head.as_slice() else {
                    return Err(format!("Line {}: expected one value", line.first));
                };
                self.set(key, v)
                    .map_err(|e| format!("Line {}: {e}", line.first))?;
            }
        }
        Ok(())
    }
}
impl Block<'_> {
    fn property(&self) -> bool {
        matches!(self.head[0], "duration" | "title" | "description" | "color")
    }
    fn actions(&self) -> impl Iterator<Item = &Self> {
        self.body.iter().filter(|b| !b.property())
    }
}
struct Compiler<'a> {
    scene: &'a Scene,
    tour: Tour,
    branches: Vec<Branch>,
    work: usize,
}
impl Compiler<'_> {
    fn sequence(&mut self, b: &Block, mut t: u64, s: &Settings) -> Result<u64> {
        if b.actions().next().is_none() {
            return Err(format!("Line {}: add an action inside the block", b.first));
        }
        for child in b.actions() {
            t = self.action(child, t, s, false).map_err(|e| {
                if e.starts_with("Line ") {
                    e
                } else {
                    format!("Line {}: {e}", child.first)
                }
            })?;
        }
        Ok(t)
    }
    fn action(
        &mut self,
        b: &Block,
        t: u64,
        parent: &Settings,
        parallel_child: bool,
    ) -> Result<u64> {
        self.work += 1;
        if self.work > 2048 {
            return Err("Walkthrough exceeds 2048 expanded actions".into());
        }
        let mut s = parent.clone();
        s.read(b)?;
        let h = b.head.as_slice();
        // The expansion index stays unique across repeats, even when names and times coincide.
        let named = matches!(h, ["branch", _]);
        if parallel_child || named {
            let name = if named { label(h[1])? } else { s.title.clone() };
            if named {
                s.branch = name.clone();
            }
            s.branch_id = self.work;
            self.branches.push(Branch {
                id: s.branch_id,
                parent: parent.branch_id,
                name,
                description: s.description.clone(),
                color: s.color.clone(),
            });
        }
        match h {
            ["parallel"] | ["parallel", "wait", _] => {
                let mut finishes = vec![];
                for (i, child) in b.actions().enumerate() {
                    let mut branch = s.clone();
                    if !child.body.iter().any(|p| p.head[0] == "color") && s.color.is_empty() {
                        branch.color =
                            ["#7044ed", "#008f7a", "#df6b19", "#ce3671", "#3173db"][i % 5].into()
                    }
                    finishes.push(
                        self.action(child, t, &branch, true)
                            .map_err(|e| format!("Line {}: {e}", child.first))?,
                    );
                }
                if finishes.is_empty() {
                    return Err("Add a parallel action".into());
                }
                finishes.sort_unstable();
                let rank = match h.get(2).copied().unwrap_or("all") {
                    "all" => finishes.len(),
                    "any" => 1,
                    "none" => return Ok(t),
                    n => n
                        .parse()
                        .map_err(|_| "Use wait all, any, none or a branch count")?,
                };
                return finishes
                    .get(rank.wrapping_sub(1))
                    .copied()
                    .ok_or("Invalid number of branches to wait for".into());
            }
            ["branch", _] => return self.sequence(b, t, &s),
            ["background"] => {
                self.sequence(b, t, &s)?;
                return Ok(t);
            }
            ["repeat" | "loop", n] => {
                let count = n
                    .parse::<usize>()
                    .ok()
                    .filter(|n| (1..=100).contains(n))
                    .ok_or("Use repeat 1–100")?;
                let mut cursor = t;
                for _ in 0..count {
                    cursor = self.sequence(b, cursor, &s)?
                }
                return Ok(cursor);
            }
            ["delay", d] | ["wait", d] => return Ok(t + time(d)?),
            ["wait"] => {
                self.tour.pauses.push(t);
                return Ok(t);
            }
            _ => {}
        }
        if b.actions().next().is_some() {
            return Err("Only settings belong inside an action".into());
        }
        let (action, from, to, mut tail) = match h {
            ["flow", a, "->", z, rest @ ..] => ("flow", *a, *z, rest),
            [
                op @ ("highlight" | "pulse" | "show" | "hide" | "zoom"),
                a,
                rest @ ..,
            ] => (*op, *a, "", rest),
            _ => return Err(format!("Unknown or incomplete action '{}'", h.join(" "))),
        };
        let mut start = t;
        while let [key, v, rest @ ..] = tail {
            if *key == "delay" {
                start += time(v)?
            } else {
                s.set(key, v)?
            }
            tail = rest;
        }
        if !tail.is_empty() {
            return Err("Missing action setting value".into());
        }
        let targets = (self.scene.target(from)?, self.scene.target(to)?);
        let find = |a: &str, z: &str| {
            self.scene
                .edges
                .iter()
                .position(|(x, y, _)| a == x && z == y)
        };
        let mut edge = find(from, to);
        let mut reverse = false;
        if action == "flow" && edge.is_none() {
            edge = find(to, from);
            reverse = true;
            if edge.is_none() {
                return Err(format!("No connection between {from} and {to}"));
            }
        }
        let end = start + s.duration;
        let (Some(from), Some(to)) = targets else {
            return Ok(end);
        };
        let internal = edge.is_some_and(|i| self.scene.edges[i].2.is_empty());
        self.tour.events.push(Event {
            start,
            end,
            from,
            to: if internal { String::new() } else { to },
            action: if internal { "pulse" } else { action }.into(),
            edge: if internal { None } else { edge },
            reverse,
            branch: s.branch,
            branch_id: s.branch_id,
            description: s.description,
            color: if s.color.is_empty() {
                "#7445ee".into()
            } else {
                s.color
            },
        });
        Ok(end)
    }
}
pub fn compile(tail: &str, first: usize, scene: &Scene) -> Result<Vec<Tour>> {
    let mut tours = vec![];
    for b in parse(tail, first)? {
        let ["walkthrough", name] = b.head.as_slice() else {
            return Err(format!(
                "Line {}: expected walkthrough \"Name\" {{",
                b.first
            ));
        };
        let name = label(name)?;
        if tours.iter().any(|t: &Tour| t.name == name) {
            return Err(format!("Duplicate walkthrough '{name}'"));
        }
        let tour = Tour {
            name,
            first: b.first,
            last: b.last,
            steps: vec![],
            events: vec![],
            pauses: vec![],
            duration: 0,
        };
        let mut c = Compiler {
            tour,
            scene,
            branches: vec![],
            work: 0,
        };
        let mut t = 0;
        for step in b.body {
            if !matches!(step.head.as_slice(), ["step"] | ["step", _]) {
                return Err(format!("Line {}: expected a step block", step.first));
            }
            let mut s = Settings {
                duration: 2000,
                ..Default::default()
            };
            if let Some(title) = step.head.get(1) {
                if title.starts_with('"') {
                    s.title = label(title)?
                } else if title.parse::<usize>().is_err() {
                    return Err(format!(
                        "Line {}: use a step number or quoted title",
                        step.first
                    ));
                }
            }
            s.read(&step)?;
            let description = std::mem::take(&mut s.description);
            let title = std::mem::take(&mut s.title);
            let start = t;
            t = c.sequence(&step, t, &s)?;
            c.tour.steps.push(Step {
                first: step.first,
                last: step.last,
                start,
                end: t,
                title: if title.is_empty() {
                    format!("Step {}", c.tour.steps.len() + 1)
                } else {
                    title
                },
                description,
                snippets: step.snippets,
                branches: std::mem::take(&mut c.branches),
            });
        }
        if c.tour.steps.is_empty() {
            return Err(format!("Line {}: add at least one step", b.first));
        }
        c.tour.duration = c
            .tour
            .events
            .iter()
            .map(|e| e.end)
            .max()
            .unwrap_or(0)
            .max(t);
        if c.tour.duration == 0 || c.tour.duration > 86400000 {
            return Err("Walkthrough duration must be between 1ms and 24h".into());
        }
        c.tour.steps.last_mut().unwrap().end = c.tour.duration;
        c.tour.events.sort_by_key(|e| e.start);
        c.tour.pauses.sort_unstable();
        c.tour.pauses.dedup();
        tours.push(c.tour);
    }
    validate_scenes(&tours)?;
    Ok(tours)
}

fn validate_scenes(tours: &[Tour]) -> Result<()> {
    use serde_json::Value;
    let names: std::collections::HashSet<_> = tours.iter().map(|t| t.name.as_str()).collect();
    for step in tours.iter().flat_map(|t| &t.steps) {
        let mut seen = std::collections::HashSet::new();
        for block in &step.snippets {
            let language = block.language.as_str();
            if !matches!(language, "scene" | "narration") {
                continue;
            }
            let n = block.first;
            if !seen.insert(language) {
                return Err(format!("Line {n}: only one {language} block per step"));
            }
            if language == "narration" {
                let valid = block
                    .text
                    .split_once(";base64,")
                    .is_some_and(|(mime, body)| {
                        let raw = body.trim_end_matches('=');
                        matches!(
                            mime,
                            "data:audio/mpeg"
                                | "data:audio/mp4"
                                | "data:audio/ogg"
                                | "data:audio/webm"
                                | "data:audio/wav"
                        ) && !raw.is_empty()
                            && raw.len() + 2 >= body.len()
                            && raw
                                .bytes()
                                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/'))
                    });
                if !valid {
                    return Err(format!("Line {n}: attach a local audio file"));
                }
                continue;
            }
            let state = serde_json::from_str::<serde_json::Map<String, Value>>(&block.text)
                .map_err(|_| format!("Line {n}: expected a JSON object inside scene"))?;
            for (key, item) in state {
                let valid = match key.as_str() {
                    "variables" => item.is_object(),
                    "queue" => item
                        .as_object()
                        .is_some_and(|v| v.values().all(Value::is_array)),
                    "database" => item
                        .as_object()
                        .is_some_and(|v| v.values().all(Value::is_object)),
                    "breakpoint" => item.is_boolean(),
                    "lines" => item.as_array().is_some_and(|v| {
                        v.iter()
                            .all(|i| i.as_i64().is_some_and(|n| n > 0 && n <= i32::MAX as i64))
                    }),
                    "choices" => item.as_object().is_some_and(|v| {
                        v.values()
                            .all(|i| i.as_str().is_some_and(|s| names.contains(s)))
                    }),
                    "status" | "traceId" => item.is_string(),
                    "request" | "response" | "payload" => true,
                    _ => false,
                };
                if !valid {
                    let hint = if key == "choices" {
                        ". Use existing walkthrough names"
                    } else {
                        ""
                    };
                    return Err(format!("Line {n}: invalid scene field '{key}'{hint}"));
                }
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use crate::{Drawing, draw};
    fn script(body: &str) -> std::result::Result<Drawing, String> {
        draw(
            &format!("kermode\nA -> B -> C\nwalkthrough \"Run\" {{\n{body}\n}}"),
            "bloom",
        )
    }
    #[test]
    fn join_times_and_outstanding_branches() {
        for (wait, expected) in [("all", 3000), ("any", 500), ("none", 0), ("2", 2000)] {
            let d = script(&format!(
                r#"step 1 {{
  parallel wait {wait} {{
    branch "Database" {{
      flow A -> B duration 1s
      flow B -> A duration 2s
    }}
    pulse C duration 500ms
    highlight B
  }}
}}
step "Next" {{ flow B -> C duration 1s }}"#
            ))
            .unwrap();
            let tour = &d.tours[0];
            assert_eq!(tour.steps[1].start, expected);
            assert_eq!(tour.duration, (expected + 1000).max(3000));
            assert_eq!(tour.events.len(), 5);
            let branches = &tour.steps[0].branches;
            assert_eq!(branches.len(), 3);
            assert_eq!(branches[0].name, "Database");
            assert!(tour.steps[1].branches.is_empty());
            assert_eq!(
                tour.events
                    .iter()
                    .filter(|e| e.branch_id == branches[0].id)
                    .count(),
                2
            );
            assert!(
                tour.events
                    .iter()
                    .any(|e| e.reverse && e.start == 1000 && e.end == 3000)
            );
        }
    }
    #[test]
    fn nested_sequence_pauses_repeat_and_background() {
        let d = script(
            r#"step "Work" {
  duration 500ms
  background {
    delay 1s
    pulse C duration 5s
  }
  repeat 2 {
    parallel {
      flow A -> B
      flow B -> C delay 250ms
    }
  }
  wait
  zoom C
}"#,
        )
        .unwrap();
        let tour = &d.tours[0];
        assert_eq!(tour.pauses, [1500]);
        assert_eq!(tour.events.len(), 6);
        assert_eq!(tour.duration, 6000);
    }
    #[test]
    fn errors_have_context() {
        for bad in [
            "pulse D",
            "flow A -> C",
            "delay -4s",
            "repeat 101 { pulse A }",
            "flow A -> B color red",
            "parallel wait 2 { pulse B }",
        ] {
            let err = script(&format!("step 1 {{\n{bad}\n}}")).err().unwrap();
            assert!(err.contains("Line 5"), "{err}");
        }
        assert!(script("step 1 {").is_err());
    }
    #[test]
    fn snippets_are_literal_and_do_not_change_timing() {
        let d = script(
            r#"step "Code" {
    ````c++
    if (a < b) { // literal
        echo("}");

    ```
    %% untouched
    ````
    pulse A
    ```log
    WARN  no reply
    ```
}"#,
        )
        .unwrap();
        let step = &d.tours[0].steps[0];
        assert_eq!(step.end, 2000);
        let blocks = &step.snippets;
        assert_eq!(blocks.len(), 2);
        assert_eq!((blocks[0].first, blocks[0].last), (5, 11));
        assert_eq!(blocks[0].language, "c++");
        assert_eq!(
            blocks[0].text,
            "if (a < b) { // literal\n    echo(\"}\");\n\n```\n%% untouched"
        );
        assert_eq!(blocks[1].text, "WARN  no reply");
    }
    #[test]
    fn snippet_errors_point_to_source_lines() {
        for (input, message) in [
            ("```js\nabc", "missing closing"),
            ("```bad label", "language"),
            ("```\n   \n```", "add code"),
            ("parallel {\n```log", "directly inside"),
            ("```log\n\u{0000}", "control characters"),
        ] {
            let err = script(&format!("step 1 {{\n{input}\nflow A -> B\n}}"))
                .err()
                .unwrap();
            assert!(err.starts_with("Line ") && err.contains(message), "{err}");
        }
    }
    #[test]
    fn long_snippets_have_a_bounded_preview() {
        let mut d = script(&format!(
            "step 1 {{\n```log\n{}END\n```\npulse B\n}}",
            "界".repeat(2000)
        ))
        .unwrap();
        let svg = String::from_utf8(d.export("svg", 1., 0, Some(0)).unwrap()).unwrap();
        assert!(svg.contains("Full text in the HTML export"));
        assert!(!svg.contains("END"));
        let html = String::from_utf8(d.export("html", 1., 0, None).unwrap()).unwrap();
        assert!(html.contains("界END"));
    }
    #[test]
    fn scene_metadata_and_audio_are_validated() {
        for body in [
            "```scene\n{bad}\n```",
            "```scene\n{\"choices\":{\"Next\":\"Unknown\"}}\n```",
            "```scene\n{\"queue\":{\"Q\":123}}\n```",
            "```narration\nhttps://example.org/file.wav\n```",
        ] {
            let err = script(&format!("step 1 {{\n{body}\npulse B\n}}"))
                .err()
                .unwrap();
            assert!(err.contains("Line 5"), "{err}");
        }
    }

    #[test]
    fn login_works_in_both_languages() {
        for catalog in [crate::NATIVE_EXAMPLES.as_str(), crate::EXAMPLES] {
            let data: serde_json::Value = serde_json::from_str(catalog).unwrap();
            for theme in crate::themes() {
                let d = draw(data["Login walkthrough"].as_str().unwrap(), theme).unwrap();
                assert_eq!(d.tours.len(), 2);
                assert_eq!(d.tours[0].duration, 12000);
                assert_eq!(d.tours[0].steps[3].start, 7000);
                assert_eq!(d.tours[0].steps.len(), 5);
                assert_eq!(d.tours[1].steps.len(), 3);
                for tour in &d.tours {
                    for (i, step) in tour.steps.iter().enumerate() {
                        assert!(!step.description.is_empty());
                        let blocks = &step.snippets;
                        assert_eq!(blocks.len(), 2);
                        assert_eq!(
                            blocks[0].language,
                            if i == 1 { "sql" } else { "javascript" }
                        );
                        assert_eq!(blocks[1].language, "log");
                    }
                }
                assert_eq!(d.tours[1].name, "Invalid password");
                assert_eq!(d.scene.edges.len(), 4);
            }
        }
    }
    #[test]
    fn passive_html_data_and_rendered_exports() {
        let mut d = script(
            r#"step "Test </script><script>alert(1)" {
   ```html
   </script><script>alert(2)</script> & more
   ```
   flow A -> B duration 100ms
   zoom B duration 100ms
}"#,
        )
        .unwrap();
        let html = String::from_utf8(d.export("html", 1., 0, None).unwrap()).unwrap();
        assert!(!html.contains("</script><script>alert"));
        let svg = String::from_utf8(d.export("animated", 1., 0, None).unwrap()).unwrap();
        roxmltree::Document::parse(&svg).unwrap();
        assert!(svg.contains("<animateMotion"));
        assert!(svg.contains("&lt;/script&gt;&lt;script&gt;alert(2)"));
        assert!(
            d.export("png", 1., 0, Some(0))
                .unwrap()
                .starts_with(b"\x89PNG")
        );
        assert!(d.export("gif", 1., 0, None).unwrap().starts_with(b"GIF"));
        assert!(d.export("pdf", 1., 0, None).unwrap().starts_with(b"%PDF"));
        assert!(d.export("png", 1., 0, Some(1)).is_err());
    }
}
