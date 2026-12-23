//! Container layout for native flowcharts. Keep the packing rules in sync with
//! dotnet/Groups.cs. Plain flows continue to use the original graph layout.
use super::*;
use crate::walk::Group;
use naiad_core::layout::{LayoutModel, LayoutModelNode, LayoutNode};
use std::fmt::Write;

#[derive(Default)]
pub(super) struct Frame {
    pub line: usize,
    pub layer: bool,
    pub collapsed: bool,
    pub hidden: bool,
}

impl Graph {
    pub(super) fn open_frame(
        &mut self,
        kind: &str,
        key: &str,
        args: &[&str],
        line: usize,
    ) -> Result<()> {
        if kind == "layer" && !self.stack.is_empty() {
            return Err("Layers must be top-level. Use group for nesting".into());
        }
        if self.stack.len() >= 32 {
            return Err("Use at most 32 nested groups".into());
        }
        if self.index.contains_key(key) {
            return Err(format!("Duplicate node or container '{key}'"));
        }
        let i = self.ensure(key)?;
        let n = &mut self.nodes[i].1;
        let args = match args {
            [s, rest @ ..] if s.starts_with('"') => {
                n.label = label(s)?;
                rest
            }
            rest => rest,
        };
        n.component.apply(args)?;
        n.defined = true;
        n.frame = Some(Frame {
            line,
            layer: kind == "layer",
            ..Default::default()
        });
        self.stack.push(i);
        self.frames.push(i);
        Ok(())
    }
    fn ancestors(&self, i: usize) -> impl Iterator<Item = usize> + '_ {
        std::iter::successors(Some(i), |&j| self.nodes[j].1.parent)
    }
    pub(super) fn visible(&self, i: usize) -> Option<usize> {
        let mut target = Some(i);
        for j in self.ancestors(i) {
            if let Some(f) = &self.nodes[j].1.frame {
                if f.hidden {
                    return None;
                } else if f.collapsed {
                    target = Some(j)
                }
            }
        }
        target
    }
    pub(super) fn owners(&self, a: usize, b: usize) -> String {
        let mut result = String::new();
        for i in self.ancestors(a).chain(
            self.ancestors(b)
                .filter(|i| !self.ancestors(a).any(|j| j == *i)),
        ) {
            if self.nodes[i].1.frame.is_some() {
                write!(result, r#"<g data-owner="{}">"#, self.nodes[i].0).unwrap();
            }
        }
        result
    }
}

// Arrange a strip or grid of siblings around the local origin. Return its size.
fn pack(items: &mut [LayoutModelNode], ids: &[usize], cols: usize, gap: f64) -> (f64, f64) {
    if ids.is_empty() {
        return (0., 0.);
    }
    let mut widths = vec![0f64; cols.min(ids.len())];
    let mut heights = vec![0f64; ids.len().div_ceil(cols)];
    for (k, &i) in ids.iter().enumerate() {
        widths[k % cols] = widths[k % cols].max(items[i].width);
        heights[k / cols] = heights[k / cols].max(items[i].height);
    }
    let centers = |sizes: &mut [f64]| {
        let extent = sizes.iter().sum::<f64>() + gap * (sizes.len() - 1) as f64;
        let mut pos = -extent / 2.;
        for s in sizes {
            let size = *s;
            *s = pos + size / 2.;
            pos += size + gap
        }
        extent
    };
    let (w, h) = (centers(&mut widths), centers(&mut heights));
    for (k, &i) in ids.iter().enumerate() {
        items[i].x = widths[k % cols];
        items[i].y = heights[k / cols];
    }
    (w, h)
}

pub(super) fn layout(
    graph: &Graph,
    nodes: Vec<LayoutNode>,
    groups: &mut Vec<Group>,
) -> LayoutModel {
    let mut items: Vec<_> = nodes
        .into_iter()
        .map(|n| LayoutModelNode {
            id: n.id,
            width: n.width,
            height: n.height,
            x: 0.,
            y: 0.,
        })
        .collect();
    let across = matches!(graph.direction, Dir::LR | Dir::RL);
    let mut children = vec![Vec::new(); items.len() + 1];
    let root = items.len();
    for (i, (_, n)) in graph.nodes.iter().enumerate() {
        if !n.frame.as_ref().is_some_and(|f| f.hidden) {
            children[n.parent.unwrap_or(root)].push(i)
        }
    }
    let minimum: Vec<_> = items.iter().map(|n| n.width).collect();
    for &i in graph.frames.iter().rev() {
        let ids = &children[i];
        let (w, h) = pack(
            &mut items,
            ids,
            if across { 1 } else { ids.len().max(1) },
            graph.gap.unwrap_or(56.),
        );
        for &j in ids {
            items[j].y += 13.;
        }
        if !graph.nodes[i].1.frame.as_ref().unwrap().collapsed {
            items[i].width = minimum[i].max(w + 48.);
            items[i].height = (h + 74.).max(84.);
        }
    }
    let layers: Vec<_> = children[root]
        .iter()
        .copied()
        .filter(|&i| {
            graph.nodes[i]
                .1
                .frame
                .as_ref()
                .is_some_and(|f| f.layer && !f.collapsed)
        })
        .collect();
    let span = layers
        .iter()
        .map(|&i| {
            if across {
                items[i].height
            } else {
                items[i].width
            }
        })
        .fold(0., f64::max);
    for i in layers {
        if across {
            items[i].height = span
        } else {
            items[i].width = span
        }
    }
    let roots = &mut children[root];
    if matches!(graph.direction, Dir::RL | Dir::BT) {
        roots.reverse()
    }
    let cols = graph
        .columns
        .unwrap_or(if across { roots.len().max(1) } else { 1 });
    let (w, h) = pack(&mut items, roots, cols, graph.gap.unwrap_or(64.));
    // Convert local positions to absolute coordinates before applying child pins.
    // Parents precede their declarations, even for nodes first mentioned by an edge.
    for i in graph
        .frames
        .iter()
        .copied()
        .chain((0..root).filter(|&i| graph.nodes[i].1.frame.is_none()))
    {
        let n = &graph.nodes[i].1;
        let (x, y) = n
            .parent
            .map(|p| (items[p].x, items[p].y))
            .unwrap_or((w / 2., h / 2.));
        let r = &mut items[i];
        (r.x, r.y) = n.position.unwrap_or((r.x + x, r.y + y));
        if let Some(f) = &n.frame {
            groups.push(Group {
                id: r.id.clone(),
                label: n.label.clone(),
                kind: if f.layer { "layer" } else { "group" },
                collapsed: f.collapsed,
                hidden: f.hidden,
                depth: graph.ancestors(i).count() - 1,
                anchor: [r.x, r.y],
                members: (0..root)
                    .filter(|&j| j != i && graph.ancestors(j).any(|p| p == i))
                    .map(|j| graph.nodes[j].0.clone())
                    .collect(),
            });
        }
    }
    // Fit each frame around its children after a drag, innermost first.
    for &i in graph.frames.iter().rev() {
        if children[i].is_empty() || graph.nodes[i].1.frame.as_ref().unwrap().collapsed {
            continue;
        }
        let (mut l, mut t, mut r, mut b) = (
            f64::INFINITY,
            f64::INFINITY,
            f64::NEG_INFINITY,
            f64::NEG_INFINITY,
        );
        for &j in &children[i] {
            let n = &items[j];
            l = l.min(n.x - n.width / 2. - 24.);
            r = r.max(n.x + n.width / 2. + 24.);
            t = t.min(n.y - n.height / 2. - 50.);
            b = b.max(n.y + n.height / 2. + 24.);
        }
        let n = &mut items[i];
        (n.x, n.y) = ((l + r) / 2., (t + b) / 2.);
        let layer = graph.nodes[i].1.frame.as_ref().unwrap().layer;
        n.width = (r - l).max(if layer && !across { span } else { minimum[i] });
        n.height = (b - t).max(if layer && across { span } else { 0. });
    }
    LayoutModel {
        width: w,
        height: h,
        nodes: items,
        edges: vec![],
        groups: vec![],
        direction: graph.direction,
    }
}
