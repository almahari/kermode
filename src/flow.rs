//! Bloom presentation and manual placement for simple Mermaid flowcharts.
//! Reuse the renderer's node measurements and layout, preserving native SVG
//! whenever a diagram uses shapes or edge semantics we can't redraw.
use roxmltree::Node;
use std::collections::BTreeMap;
use std::fmt::Write;

type Positions = BTreeMap<String, (f64, f64)>;
pub fn placements(source: &str) -> Result<Positions, String> {
    let mut result = Positions::new();
    for (n, line) in source.lines().enumerate() {
        if let Some(rest) = line.trim().strip_prefix("%% @place ") {
            let parts: Vec<_> = rest.split_whitespace().collect();
            if let [id, x, y] = parts.as_slice()
                && let (Ok(x), Ok(y)) = (x.parse::<f64>(), y.parse::<f64>())
                && x.abs() <= 100000.
                && y.abs() <= 100000.
            {
                result.insert(id.to_string(), (x, y));
            } else {
                return Err(format!(
                    "Line {} needs %% @place ID X Y with coordinates between -100000 and 100000",
                    n + 1
                ));
            }
        }
    }
    Ok(result)
}

struct BoxNode<'a> {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    diamond: bool,
    pill: bool,
    label: &'a str,
    fill: &'a str,
    stroke: &'a str,
    ink: &'a str,
}
fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn class(n: Node, c: &str) -> bool {
    n.attribute("class")
        .is_some_and(|s| s.split_whitespace().any(|a| a == c))
}

pub fn layout(svg: &str, source: &str, positions: &Positions, bloom: bool) -> Option<String> {
    if source.contains("subgraph")
        || source.contains("linkStyle")
        || source.contains("classDef")
        || source.contains("click ")
        || source.contains("---")
        || source.contains("%%{")
        || source.contains("@{")
    {
        return None;
    }
    let doc = roxmltree::Document::parse(svg).ok()?;
    let mut nodes = BTreeMap::new();
    let mut edges = vec![];
    let mut labels = BTreeMap::new();
    let mut line = "#65677a";
    for g in doc.descendants().filter(|g| g.has_tag_name("g")) {
        if class(g, "edgePaths") && !bloom {
            line = g.attribute("stroke")?
        }
        if class(g, "edge") {
            if !class(g, "edge-pattern-solid")
                || !class(g, "edge-thickness-normal")
                || g.children().filter(|c| class(*c, "marker")).count() != 1
            {
                return None;
            }
            let (from, to) = g
                .attribute("data-ast")?
                .strip_prefix("e:")?
                .split_once('>')?;
            if from == to {
                return None;
            }
            edges.push((from, to, g.attribute("data-id")?));
        }
        if class(g, "edgeLabel") {
            let t = g.children().find(|n| n.has_tag_name("text"))?;
            if t.children().count() != 1 {
                return None;
            }
            labels.insert(g.attribute("data-id")?, t.text()?);
        }
        if !class(g, "node") {
            continue;
        }
        let id = g.attribute("data-id")?;
        let (x, y) = g
            .attribute("transform")?
            .strip_prefix("translate(")?
            .strip_suffix(')')?
            .split_once(',')?;
        let shape = g.first_element_child()?;
        let t = shape.next_sibling_element()?;
        if !t.has_tag_name("text")
            || t.children().count() != 1
            || t.next_sibling_element().is_some()
        {
            return None;
        }
        let diamond = (shape.has_tag_name("polygon")
            || (shape.has_tag_name("path") && shape.attribute("d")?.matches('Q').count() == 4))
            && source.contains(&format!("{id}{{"));
        if !diamond && !shape.has_tag_name("rect") {
            return None;
        }
        let pill = shape
            .attribute("rx")
            .and_then(|s| s.parse::<f64>().ok())
            .is_some_and(|r| r > 16.);
        let label = t.text()?;
        let mut fill = shape.attribute("fill")?;
        let mut stroke = shape.attribute("stroke")?;
        let mut ink = t
            .attribute("fill")
            .or_else(|| g.parent()?.attribute("fill"))?;
        let x = x.parse::<f64>().ok()?;
        let y = y.parse::<f64>().ok()?;
        let width = shape
            .attribute("width")
            .unwrap_or("160")
            .parse::<f64>()
            .ok()?;
        if bloom {
            let center = doc.root_element().attribute("width")?.parse::<f64>().ok()? / 2.;
            let colors = if diamond {
                ("#fff3d8", "#e7a138", "#894e0e")
            } else if pill {
                ("#eee8ff", "#8960ed", "#5834af")
            } else if x < center - 10. {
                ("#dff8ee", "#30b38b", "#14664f")
            } else if x > center + 10. {
                ("#ffe8ed", "#ed768c", "#a83953")
            } else {
                ("#e3efff", "#5797ef", "#2459a4")
            };
            if fill == "#f0f1fe" {
                fill = colors.0
            }
            if stroke == "#6a6fdc" {
                stroke = colors.1
            }
            if t.attribute("fill").is_none() {
                ink = colors.2
            }
        }
        let w = if diamond {
            (label.chars().count() as f64 * 16. + 44.).max(168.)
        } else {
            (width + 16.).max(176.)
        };
        nodes.insert(
            id,
            BoxNode {
                x,
                y,
                w,
                h: if diamond { 88. } else { 48. },
                diamond,
                pill,
                label,
                fill,
                stroke,
                ink,
            },
        );
    }
    if nodes.is_empty() || positions.keys().any(|id| !nodes.contains_key(id.as_str())) {
        return None;
    }
    let direction = source.lines().find_map(|line| {
        let mut tokens = line.split_whitespace();
        matches!(tokens.next()?, "flowchart" | "graph")
            .then(|| tokens.next().unwrap_or("TD").trim_end_matches(';'))
    })?;
    let horizontal = matches!(direction, "LR" | "RL");
    // Leave long edges, cycles, and parallel links to the native router.
    let axis = |node: &BoxNode| if horizontal { node.x } else { node.y };
    let mut ranks = nodes.values().map(axis).collect::<Vec<_>>();
    ranks.sort_by(f64::total_cmp);
    ranks.dedup();
    let rank = |node: &BoxNode| ranks.binary_search_by(|a| a.total_cmp(&axis(node))).ok();
    if positions.is_empty() {
        let mut seen = std::collections::BTreeSet::new();
        for &(from, to, id) in &edges {
            let (mut a, mut b) = (rank(nodes.get(from)?)?, rank(nodes.get(to)?)?);
            if matches!(direction, "BT" | "RL") {
                std::mem::swap(&mut a, &mut b)
            }
            if b != a + 1
                || !seen.insert((from, to))
                || labels.get(id).is_some_and(|s| s.chars().count() > 9)
            {
                return None;
            }
        }
    }
    // Compact vertical space used by square decisions.
    let mut levels = vec![];
    let mut top = 0.;
    for y in ranks.iter().filter(|_| !horizontal) {
        let h = nodes
            .values()
            .filter(|n| n.y == *y)
            .map(|n| n.h)
            .fold(0., f64::max);
        levels.push(top + h / 2.);
        top += h + 54.;
    }
    let (mut left, mut right, mut up, mut down) = (
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
    );
    for (id, n) in &mut nodes {
        if bloom {
            n.x *= 1.55;
        }
        if !horizontal && bloom {
            n.y = levels[ranks.binary_search_by(|a| a.total_cmp(&n.y)).ok()?]
        }
        if let Some(&p) = positions.get(*id) {
            (n.x, n.y) = p;
        }
        left = left.min(n.x - n.w / 2.);
        right = right.max(n.x + n.w / 2.);
        up = up.min(n.y - n.h / 2.);
        down = down.max(n.y + n.h / 2.);
    }
    let boxes: crate::routing::Boxes = if positions.is_empty() {
        Default::default()
    } else {
        nodes
            .iter()
            .map(|(&id, n)| (id, crate::routing::Bounds::new(n.x, n.y, n.w, n.h)))
            .collect()
    };
    let mut out = String::new();
    for (from, to, id) in edges {
        let (a, b) = (nodes.get(from)?, nodes.get(to)?);
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let (sx, sy) = (dx.signum(), dy.signum());
        let (x, y, u, v) = (a.x, a.y, b.x, b.y);
        let (s, t) = (y + sy * a.h / 2., v - sy * b.h / 2.);
        let (l, r) = (x + sx * a.w / 2., u - sx * b.w / 2.);
        let (mut path, mut lx, mut ly) = if dy.abs() < 1.
            || ((horizontal || dy.abs() < (a.h + b.h) / 2.) && dx.abs() > (a.w + b.w) / 2.)
        {
            let m = (l + r) / 2.;
            (
                format!("M{l} {y} C{m} {y} {m} {v} {r} {v}"),
                m,
                (y + v) / 2.,
            )
        } else if a.diamond && (u - l) * sx > 14. && (t - y) * sy > 14. {
            let p = u - 12. * sx;
            let q = y + 12. * sy;
            (
                format!("M{l} {y} H{p} Q{u} {y} {u} {q} V{t}"),
                (l + u) / 2.,
                y - 16.,
            )
        } else if dx.abs() > 30. && (t - s) * sy > 42. {
            let m = (s + t) / 2.;
            let (p, q, h, k) = (m - sy * 10., m + sy * 10., x + sx * 10., u - sx * 10.);
            (
                format!("M{x} {s} V{p} Q{x} {m} {h} {m} H{k} Q{u} {m} {u} {q} V{t}"),
                (x + u) / 2.,
                m,
            )
        } else {
            let m = (s + t) / 2.;
            (
                format!("M{x} {s} C{x} {m} {u} {m} {u} {t}"),
                (x + u) / 2.,
                m,
            )
        };
        if boxes.len() >= 3 {
            let mut probe = Vec::new();
            kurbo::flatten(kurbo::BezPath::from_svg(&path).ok()?, 0.75, |el| {
                if let kurbo::PathEl::LineTo(p) | kurbo::PathEl::MoveTo(p) = el {
                    probe.push(naiad_core::layout::Point { x: p.x, y: p.y });
                }
            });
            if let Some((points, label)) = crate::routing::detour(&boxes, from, to, &probe) {
                path.clear();
                for (i, p) in points.iter().enumerate() {
                    left = left.min(p.x);
                    right = right.max(p.x);
                    up = up.min(p.y);
                    down = down.max(p.y);
                    write!(path, "{}{} {}", if i == 0 { "M" } else { "L" }, p.x, p.y).ok()?;
                }
                if let Some(text) = labels.get(id) {
                    let w = text.chars().count() as f64 * 4. + 7.;
                    left = left.min(label.x - w);
                    right = right.max(label.x + w);
                    up = up.min(label.y - 11.);
                    down = down.max(label.y + 11.);
                }
                (lx, ly) = (label.x, label.y);
            }
        }
        write!(out,r#"<path d="{path}" fill="none" stroke="{line}" stroke-width="1.8" marker-end="url(#tip)"/>"#).ok()?;
        if let Some(label) = labels.get(id) {
            let w = label.chars().count() as f64 * 8. + 14.;
            write!(out,r#"<g transform="translate({lx},{ly})"><rect x="{}" y="-11" width="{w}" height="22" rx="6" fill="{}"/><text y="5" font-size="14" fill="{}">{}</text></g>"#,-w/2.,b.fill,b.ink,escape(label)).ok()?;
        }
    }
    for (id, n) in nodes {
        let (w, h) = (n.w / 2., n.h / 2.);
        write!(out,r#"<g data-id="{}" transform="translate({},{})" fill="{}" stroke="{}" stroke-width="1.8">"#,escape(id),n.x,n.y,n.fill,n.stroke).ok()?;
        if n.diamond {
            write!(
                out,
                r#"<path stroke-linejoin="round" d="M0 -{h} L{w} 0 L0 {h} L-{w} 0Z"/>"#
            )
            .ok()?;
        } else {
            write!(
                out,
                r#"<rect x="-{w}" y="-{h}" width="{}" height="{}" rx="{}"/>"#,
                n.w,
                n.h,
                if n.pill { h } else { 10. }
            )
            .ok()?;
        }
        write!(
            out,
            r#"<text y="5.5" fill="{}" stroke="none">{}</text></g>"#,
            n.ink,
            escape(n.label)
        )
        .ok()?;
    }
    let (width, height) = (right - left + 40., down - up + 40.);
    Some(format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="{} {} {width} {height}" role="img" font-family="Arial, sans-serif" font-size="16" font-weight="600" text-anchor="middle"><defs><marker id="tip" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0 0L10 5L0 10L2 5Z" fill="{line}"/></marker></defs>{out}</svg>"#,
        left - 20.,
        up - 20.
    ))
}
