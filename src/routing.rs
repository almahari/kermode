//! Reroute obstructed connections after placement. Match the candidates and
//! clearances in dotnet/Routing.cs so exports and playback use the same path.
use naiad_core::layout::Point;
use std::collections::BTreeMap;

pub struct Bounds {
    center: [f64; 2],
    half: [f64; 2],
}

impl Bounds {
    pub fn new(x: f64, y: f64, w: f64, h: f64) -> Self {
        Self {
            center: [x, y],
            half: [w / 2., h / 2.],
        }
    }

    fn intersects(&self, p: [f64; 2], q: [f64; 2]) -> bool {
        let [x, y] = self.center;
        let (hx, hy) = (self.half[0] + 8., self.half[1] + 8.);
        let (dx, dy) = (q[0] - p[0], q[1] - p[1]);
        if ((p[0] + q[0]) / 2. - x).abs() > dx.abs() / 2. + hx
            || ((p[1] + q[1]) / 2. - y).abs() > dy.abs() / 2. + hy
        {
            return false;
        }
        (dy * (x - p[0]) - dx * (y - p[1])).abs() <= dy.abs() * hx + dx.abs() * hy
    }
}

pub type Boxes<'a> = BTreeMap<&'a str, Bounds>;
pub fn detour(
    boxes: &Boxes,
    from: &str,
    to: &str,
    original: &[Point],
) -> Option<(Vec<Point>, Point)> {
    if from == to || boxes.len() < 3 {
        return None;
    }
    let (a, b) = (boxes.get(from)?, boxes.get(to)?);
    let blocked = boxes.iter().any(|(&id, n)| {
        id != from
            && id != to
            && original
                .windows(2)
                .any(|s| n.intersects([s[0].x, s[0].y], [s[1].x, s[1].y]))
    });
    if !blocked {
        return None;
    }
    let mut best = f64::INFINITY;
    let mut result: Option<Vec<[f64; 2]>> = None;
    let mut consider = |first: [f64; 2], last: [f64; 2], i: usize, j: usize| {
        let (mut p, mut q) = (a.center, b.center);
        let (u, v) = (first[i] - p[i], last[j] - q[j]);
        if u.abs() < a.half[i] + 12. || v.abs() < b.half[j] + 12. {
            return;
        }
        let score = u.abs() + v.abs() + (first[0] - last[0]).abs() + (first[1] - last[1]).abs();
        if score >= best {
            return;
        }
        p[i] += u.signum() * a.half[i];
        q[j] += v.signum() * b.half[j];
        for (&id, n) in boxes {
            if (id != from && n.intersects(p, first))
                || (id != to && n.intersects(last, q))
                || n.intersects(first, last)
            {
                return;
            }
        }
        best = score;
        result = Some(if i == j {
            vec![p, first, last, q]
        } else {
            vec![p, first, q]
        });
    };
    for axis in 0..2 {
        let mut elbow = a.center;
        elbow[axis] = b.center[axis];
        consider(elbow, elbow, axis, 1 - axis);
    }
    for axis in 0..2 {
        if a.center[1 - axis] == b.center[1 - axis] {
            continue;
        }
        let mut lane = |at: f64| {
            let (mut first, mut last) = (a.center, b.center);
            first[axis] = at;
            last[axis] = at;
            consider(first, last, axis, axis);
        };
        lane((a.center[axis] + b.center[axis]) / 2.);
        for n in boxes.values() {
            lane(n.center[axis] - n.half[axis] - 24.);
            lane(n.center[axis] + n.half[axis] + 24.);
        }
    }
    let points = result?;
    let mut label = Point { x: 0., y: 0. };
    let mut longest = 0.;
    for s in points.windows(2) {
        let (p, q) = (s[0], s[1]);
        let score = (p[0] - q[0]).abs() * 2. + (p[1] - q[1]).abs();
        if score > longest {
            longest = score;
            label = Point {
                x: (p[0] + q[0]) / 2.,
                y: (p[1] + q[1]) / 2.,
            };
        }
    }
    Some((
        points.into_iter().map(|[x, y]| Point { x, y }).collect(),
        label,
    ))
}
