use super::*;
use naiad_core::layout::*;
use naiad_core::text::{Font, Measurer, Style, TableMeasurer};
use naiad_core::theme::{Theme, ThemeConfig};
use std::fmt::Write;
fn measure(s: &str, size: f64) -> f64 {
    TableMeasurer
        .width(
            s,
            &Font {
                family: "Arial".into(),
                size,
                weight: 700,
            },
            Style::NONE,
        )
        .ceil()
}
fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn plan(graph: &Graph, groups: &mut Vec<crate::walk::Group>) -> Result<LayoutModel> {
    let mut g = LayoutGraph {
        direction: graph.direction,
        spacing: LayoutSpacing {
            node: graph.gap.unwrap_or(58.),
            rank: graph.gap.unwrap_or(64.),
            edge: 16.,
        },
        ..Default::default()
    };
    for (id, n) in &graph.nodes {
        let w = measure(&n.label, 16.);
        let (width, height) = match n.component.shape {
            _ if n.frame.is_some() => ((w * 2. + 76.).max(166.), 52.),
            Shape::Diamond => ((w * 1.7 + 44.).max(150.), 94.),
            Shape::Circle => {
                let d = (w + 36.).max(82.);
                (d, d)
            }
            Shape::Database => ((w + 48.).max(145.), 76.),
            Shape::Document => ((w + 50.).max(142.), 64.),
            Shape::Hexagon => ((w + 72.).max(150.), 60.),
            Shape::Subroutine => ((w + 68.).max(150.), 54.),
            _ => ((w + 50.).max(142.), 50.),
        };
        g.nodes.push(LayoutNode {
            id: id.clone(),
            width,
            height,
            ..Default::default()
        })
    }
    if !graph.frames.is_empty() {
        return Ok(groups::layout(graph, g.nodes, groups));
    }
    if graph.columns.is_none() {
        for (i, e) in graph.edges.iter().enumerate() {
            g.edges.push(LayoutEdge {
                id: i.to_string(),
                source: graph.nodes[e.from].0.clone(),
                target: graph.nodes[e.to].0.clone(),
                min_len: 1.,
                label: (!e.label.is_empty()).then(|| Size {
                    width: measure(&e.label, 14.) + 18.,
                    height: 26.,
                }),
                ..Default::default()
            })
        }
    }
    let mut model = layout(&g).map_err(|e| format!("Layout failed: {e:?}"))?;
    let w = g.nodes.iter().map(|n| n.width).fold(0., f64::max);
    let h = g.nodes.iter().map(|n| n.height).fold(0., f64::max);
    for n in &mut model.nodes {
        let i = graph.index[&n.id];
        if let Some(cols) = graph.columns {
            n.x = w / 2. + (i % cols) as f64 * (w + g.spacing.node);
            n.y = h / 2. + (i / cols) as f64 * (h + g.spacing.rank);
        }
        if let Some((x, y)) = graph.nodes[i].1.position {
            n.x = x;
            n.y = y
        }
    }
    Ok(model)
}

struct Bounds {
    left: f64,
    right: f64,
    top: f64,
    bottom: f64,
}
impl Bounds {
    fn add(&mut self, x: f64, y: f64, w: f64, h: f64) {
        self.left = self.left.min(x - w);
        self.right = self.right.max(x + w);
        self.top = self.top.min(y - h);
        self.bottom = self.bottom.max(y + h);
    }
}

// Intersect a center-to-point ray with the outline. For manual positions the
// point is the other node center, otherwise it is the nearest router waypoint.
fn port(n: &LayoutModelNode, shape: Shape, p: Point) -> Point {
    let dx = p.x - n.x;
    let dy = p.y - n.y;
    let u = 2. * dx.abs() / n.width;
    let v = 2. * dy.abs() / n.height;
    let scale = match shape {
        Shape::Diamond => u + v,
        Shape::Hexagon => v.max(u + v * 36. / n.width),
        Shape::Circle => u.hypot(v),
        _ => u.max(v),
    }
    .max(0.00001);
    let (mut x, mut y) = (dx / scale, dy / scale);
    if matches!(shape, Shape::Document) && y > 20. {
        // Intersect the ray with the two quadratic waves on the bottom edge.
        let (mut lo, mut hi) = (0., 1.);
        for _ in 0..18 {
            let t = (lo + hi) / 2.;
            let r = 2. * x * t / n.width;
            if y * t > 26. - 24. * r * (1. - r.abs()) {
                hi = t;
            } else {
                lo = t;
            }
        }
        x *= hi;
        y *= hi;
    }
    Point {
        x: n.x + x,
        y: n.y + y,
    }
}
fn center(n: &LayoutModelNode) -> Point {
    Point { x: n.x, y: n.y }
}
fn route(a: &LayoutModelNode, b: &LayoutModelNode, edge: Option<&LayoutModelEdge>) -> Vec<Point> {
    if let Some(edge) = edge {
        let points: Vec<_> = edge
            .points
            .iter()
            .map(|p| Point { x: p.x, y: p.y })
            .collect();
        if points.len() >= 2 {
            return points;
        }
    }
    if a.id == b.id {
        let x = a.x + a.width / 2. + 36.;
        let y = a.y - a.height / 2. - 36.;
        return vec![Point { x, y: a.y }, Point { x, y }, Point { x: a.x, y }];
    }
    vec![center(b), center(a)]
}

pub(super) fn draw(graph: Graph, name: &str) -> Result<Drawing> {
    let mut scene = crate::walk::Scene::default();
    let model = plan(&graph, &mut scene.groups)?;
    let grouped = !graph.frames.is_empty();
    let config = ThemeConfig {
        theme: (name != "bloom").then(|| name.to_string()),
        literal: true,
        ..Default::default()
    };
    let palette = Theme::new(&config, "flowchart", &mut vec![]);
    let background = name.contains("dark").then_some("#191c2b");
    let ink = palette.value("nodeTextColor");
    let line = graph
        .line
        .clone()
        .unwrap_or_else(|| palette.value("lineColor"));
    let fill = palette.value("mainBkg");
    let stroke = palette.value("nodeBorder");
    let mut bounds = Bounds {
        left: f64::INFINITY,
        right: f64::NEG_INFINITY,
        top: f64::INFINITY,
        bottom: f64::NEG_INFINITY,
    };
    let orient = if graph.edges.iter().any(|e| e.arrow == Arrow::Both) {
        "auto-start-reverse"
    } else {
        "auto"
    };
    let mut body = format!(
        r#"<defs><marker id="arrow" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="{orient}"><path d="M0 0L10 5L0 10L2 5Z" fill="{line}"/></marker>"#
    );
    if graph.edges.iter().any(|e| e.arrow == Arrow::Thick) {
        write!(body,r#"<marker id="thick" viewBox="0 0 10 10" markerUnits="userSpaceOnUse" markerWidth="14" markerHeight="14" refX="9" refY="5" orient="auto"><path d="M0 0L10 5L0 10L2 5Z" fill="{line}"/></marker>"#).unwrap();
    }
    body.push_str("</defs>");
    for &i in &graph.frames {
        if graph.visible(i) != Some(i) {
            continue;
        }
        let (id, node) = &graph.nodes[i];
        let f = node.frame.as_ref().unwrap();
        let r = &model.nodes[i];
        let (x, y, w, h) = (r.x, r.y, r.width / 2., r.height / 2.);
        bounds.add(x, y, w, h);
        let c = &node.component;
        let (fill, stroke, text) = if background.is_some() {
            ("#28283f", "#918bc0", "#eeeaff")
        } else if f.layer {
            ("#eff6ff", "#7aa7de", "#244c86")
        } else {
            ("#f5f2ff", "#a797e0", "#543a99")
        };
        let fill = c.fill.as_deref().unwrap_or(fill);
        let stroke = c.stroke.as_deref().unwrap_or(stroke);
        let text = c.text.as_deref().unwrap_or(text);
        let dash = if f.layer || f.collapsed {
            ""
        } else {
            r#" stroke-dasharray="7 4""#
        };
        let kind = if f.layer { "layer" } else { "group" };
        let owners = graph.owners(i, i);
        let close = "</g>".repeat(owners.matches("<g ").count());
        let y_label = if f.collapsed { 5. } else { 24. - h };
        let icon = if f.collapsed {
            "M0 -5L6 0L0 5Z"
        } else {
            "M0 -3L8 -3L4 3Z"
        };
        write!(body,r#"{owners}<g data-id="{id}" data-kind="{kind}" transform="translate({x},{y})"><rect x="-{w}" y="-{h}" width="{}" height="{}" rx="14" fill="{fill}" stroke="{stroke}" stroke-width="1.6"{dash}/><path transform="translate({},{})" fill="{text}" d="{icon}"/><text text-anchor="start" x="{}" y="{y_label}" font-size="15" fill="{text}">{}</text></g>{close}"#,r.width,r.height,14.-w,y_label-5.,30.-w,escape(&node.label)).unwrap();
    }
    let boxes: crate::routing::Boxes =
        if grouped || graph.nodes.iter().any(|(_, n)| n.position.is_some()) {
            model
                .nodes
                .iter()
                .filter(|n| {
                    let i = graph.index[&n.id];
                    graph.visible(i) == Some(i)
                        && graph.nodes[i].1.frame.as_ref().is_none_or(|f| f.collapsed)
                })
                .map(|n| {
                    (
                        n.id.as_str(),
                        crate::routing::Bounds::new(n.x, n.y, n.width, n.height),
                    )
                })
                .collect()
        } else {
            Default::default()
        };
    let mut labels = String::new();
    for (i, e) in graph.edges.iter().enumerate() {
        let orig = (&graph.nodes[e.from].0, &graph.nodes[e.to].0);
        let pair = graph.visible(e.from).zip(graph.visible(e.to));
        let Some((ia, ib)) = pair.filter(|&(a, b)| a != b || (a == e.from && b == e.to)) else {
            scene
                .edges
                .push((orig.0.clone(), orig.1.clone(), String::new()));
            continue;
        };
        let (key_a, na) = &graph.nodes[ia];
        let (key_b, nb) = &graph.nodes[ib];
        let owners = graph.owners(ia, ib);
        let close = "</g>".repeat(owners.matches("<g ").count());
        let a = model.node(key_a).ok_or("Missing source node")?;
        let b = model.node(key_b).ok_or("Missing target node")?;
        let auto =
            !grouped && graph.columns.is_none() && na.position.is_none() && nb.position.is_none();
        let edge = if auto {
            model.edge(&i.to_string())
        } else {
            None
        };
        let mut points = route(a, b, edge);
        let last = points.len() - 1;
        points[0] = port(a, na.component.shape, points[0]);
        points[last] = port(b, nb.component.shape, points[last]);
        let detour_label =
            if let Some((route, label)) = crate::routing::detour(&boxes, key_a, key_b, &points) {
                points = route;
                let end = points.len() - 1;
                points[0] = port(a, na.component.shape, points[0]);
                points[end] = port(b, nb.component.shape, points[end]);
                Some(label)
            } else {
                None
            };
        let mut d = String::new();
        for (j, p) in points.iter().enumerate() {
            bounds.add(p.x, p.y, 0., 0.);
            write!(d, "{}{} {}", if j == 0 { "M" } else { "L" }, p.x, p.y).unwrap()
        }
        scene
            .edges
            .push((orig.0.clone(), orig.1.clone(), d.clone()));
        let extra = match e.arrow {
            Arrow::Dashed => r#" stroke-dasharray="6 5""#,
            Arrow::Dotted => r#" stroke-linecap="round" stroke-dasharray="0.1 5""#,
            Arrow::Both => r#" marker-start="url(#arrow)""#,
            _ => "",
        };
        let (width, marker) = if e.arrow == Arrow::Thick {
            (4., "thick")
        } else {
            (1.8, "arrow")
        };
        write!(body,r#"{owners}<path d="{d}" stroke="{line}"{extra} fill="none" stroke-width="{width}" stroke-linejoin="round" marker-end="url(#{marker})"/>{close}"#).unwrap();
        if !e.label.is_empty() {
            let Point { x, y } = detour_label
                .or_else(|| edge.and_then(|p| p.label))
                .unwrap_or_else(|| {
                    if a.id == b.id {
                        points[1]
                    } else {
                        Point {
                            x: (points[0].x + points[last].x) / 2.,
                            y: (points[0].y + points[last].y) / 2.,
                        }
                    }
                });
            let w = measure(&e.label, 14.) / 2. + 8.;
            bounds.add(x, y, w, 13.);
            write!(labels,r#"{owners}<g transform="translate({x},{y})"><rect x="-{w}" y="-12" width="{}" height="24" rx="6" fill="{}"/><text y="5" font-size="14" fill="{ink}">{}</text></g>{close}"#,w*2.,background.unwrap_or("#ffffff"),escape(&e.label)).unwrap();
        }
    }
    body.push_str(&labels);
    for (i, (id, node)) in graph.nodes.iter().enumerate() {
        if node.frame.is_some() || graph.visible(i) != Some(i) {
            continue;
        }
        let owners = graph.owners(i, i);
        let close = "</g>".repeat(owners.matches("<g ").count());
        body.push_str(&owners);
        let n = model.node(id).ok_or("Missing node")?;
        let c = &node.component;
        let (f, s, t) = if name == "bloom" {
            match c.shape {
                Shape::Pill | Shape::Circle => ("#eee8ff", "#8960ed", "#5834af"),
                Shape::Diamond => ("#fff3d8", "#e7a138", "#894e0e"),
                Shape::Database => ("#dff8ee", "#30b38b", "#14664f"),
                Shape::Document => ("#ffecf2", "#dc6790", "#932751"),
                Shape::Hexagon => ("#e0f6fa", "#2ba5b7", "#116573"),
                Shape::Box | Shape::Subroutine => ("#e3efff", "#5797ef", "#2459a4"),
            }
        } else {
            (fill.as_str(), stroke.as_str(), ink.as_str())
        };
        let (x, y, w, h) = (n.x, n.y, n.width / 2., n.height / 2.);
        bounds.add(x, y, w, h);
        write!(body,r#"<g data-id="{id}" transform="translate({x},{y})" fill="{}" stroke="{}" stroke-width="1.8" stroke-linejoin="round">"#,c.fill.as_deref().unwrap_or(f),c.stroke.as_deref().unwrap_or(s)).unwrap();
        match c.shape{
            Shape::Circle=>write!(body,r#"<circle r="{w}"/>"#),
            Shape::Diamond=>write!(body,r#"<path d="M0 -{h}L{w} 0L0 {h}L-{w} 0Z"/>"#),
            Shape::Document=>write!(body,r#"<path d="M-{w} -32 H{w} V26 Q{} 14 0 26 Q{} 38 -{w} 26 Z"/>"#,w/2.,-w/2.),
            Shape::Hexagon=>write!(body,r#"<path d="M-{w} 0 L-{a} -{h} H{a} L{w} 0 L{a} {h} H-{a} Z"/>"#,a=w-18.),
            Shape::Subroutine=>write!(body,r#"<path d="M-{w} -{h} H{w} V{h} H-{w} Z M-{a} -{h} V{h} M{a} -{h} V{h}"/>"#,a=w-11.),
            Shape::Database=>write!(body,r#"<path d="M-{w} -28 A{w} 10 0 0 1 {w} -28 V28 A{w} 10 0 0 1 -{w} 28 Z M-{w} -28 A{w} 10 0 0 0 {w} -28"/>"#),
            _=>write!(body,r#"<rect x="-{w}" y="-{h}" width="{}" height="{}" rx="{}"/>"#,n.width,n.height,if matches!(c.shape,Shape::Pill){h}else{10.})
        }.unwrap();
        write!(
            body,
            r#"<text y="5.5" fill="{}" stroke="none">{}</text></g>{close}"#,
            c.text
                .as_deref()
                .or_else(|| c.fill.as_deref().and_then(|fill| palette.ink(fill)))
                .unwrap_or(t),
            escape(&node.label)
        )
        .unwrap();
    }
    if !bounds.left.is_finite() {
        bounds.add(0., 0., 100., 40.);
    }
    let x = bounds.left - 24.;
    let y = bounds.top - 24.;
    let width = bounds.right + 24. - x;
    let height = bounds.bottom + 24. - y;
    let bg = background
        .map(|color| {
            format!(r#"<rect x="{x}" y="{y}" width="{width}" height="{height}" fill="{color}"/>"#)
        })
        .unwrap_or_default();
    let svg = format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="{x} {y} {width} {height}" role="img" font-family="Arial, sans-serif" font-size="16" font-weight="bold" text-anchor="middle">{bg}{body}</svg>"#
    );
    scene.file_links = graph.file_links;
    Ok(Drawing {
        svg,
        warnings: vec![],
        kind: "flowchart",
        background,
        placeable: true,
        scene,
        tours: vec![],
    })
}
