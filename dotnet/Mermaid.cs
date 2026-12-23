namespace Kermode;

internal static class Mermaid
{
    private static string? Attr(XElement e, string key) => (string?)e.Attribute(key);

    private static bool Has(XElement e, string cls) =>
        Attr(e, "class")?.Split(' ').Contains(cls) == true;

    private static double Num(XElement e, string key, double fallback = 0) =>
        double.TryParse(Attr(e, key), out double v) ? v : fallback;

    private static (double, double)? Center(XElement g)
    {
        var t = Attr(g, "transform");
        if (t == null || !t.StartsWith("translate(") || !t.EndsWith(')'))
            return null;
        var pair = t[10..^1].Split(',');
        return
            pair.Length == 2
            && double.TryParse(pair[0], out var x)
            && double.TryParse(pair[1], out var y)
            ? (x, y)
            : null;
    }

    private sealed record Box(
        string Key,
        string Text,
        string Shape,
        double W,
        double H,
        string Fill,
        string Stroke,
        string Ink
    )
    {
        public double X,
            Y;
    }

    public static Drawing Render(string source, string theme)
    {
        bool bloom = theme == "bloom";
        var result = Naiad.Query(
            new
            {
                op = "render",
                source,
                theme = bloom ? null : theme,
                variables = bloom
                    ? new
                    {
                        primaryColor = "#eee8ff",
                        primaryBorderColor = "#8657eb",
                        lineColor = "#63667d",
                        pie1 = "#9b78ef",
                        pie2 = "#57c6aa",
                        pie3 = "#ffc469",
                        pie4 = "#f98799",
                    }
                    : null,
            }
        );
        string svg = result.GetProperty("svg").GetString()!,
            kind = result.GetProperty("kind").GetString()!;
        var warnings = result.GetProperty("warnings").Deserialize<string[]>()!;
        string? background = theme.Contains("dark") ? "#191c2b" : null;
        var positions = new Dictionary<string, (double, double)>();
        int row = 0;
        foreach (string line in source.Split('\n'))
        {
            row++;
            var s = line.Trim();
            if (!s.StartsWith("%% @place "))
                continue;
            if (
                s[10..].Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
                is not [var key, var x, var y]
            )
                throw Error($"Line {row}: expected %% @place ID X Y");
            positions[key] = At(row, () => (Coord(x), Coord(y)));
        }
        var scene = new Scene();
        bool placeable = false;
        var root = XElement.Parse(svg);
        if (kind == "flowchart")
        {
            var groups = root.Descendants().Where(e => e.Name.LocalName == "g").ToArray();
            foreach (var g in groups)
                if (
                    Attr(g, "data-ast") is string ast
                    && ast.StartsWith("e:")
                    && ast[2..].Split('>', 2) is [var a, var b]
                    && g.Elements().FirstOrDefault()?.Attribute("d") is XAttribute path
                )
                    scene.Edges.Add([a, b, path.Value]);
            var custom = TryLayout(
                root,
                groups,
                scene,
                source,
                positions,
                bloom,
                background,
                warnings
            );
            placeable = custom != null;
            if (custom != null && (bloom || positions.Count != 0))
                return custom;
            ReadNodes(scene, groups);
        }
        if (positions.Count > 0)
            throw Error(
                "Check the node ID. Manual placement needs a simple flowchart with boxes, pills or decisions and --> arrows."
            );
        if (background != null)
        {
            var v = Attr(root, "viewBox")!.Split(' ');
            svg = svg.Insert(
                svg.IndexOf('>') + 1,
                $"<rect x=\"{v[0]}\" y=\"{v[1]}\" width=\"100%\" height=\"100%\" fill=\"{background}\"/>"
            );
        }
        return new(svg, kind, background, placeable, scene, warnings);
    }

    private static void ReadNodes(Scene scene, XElement[] groups)
    {
        List<string> paths = [],
            ids = [];
        foreach (var g in groups)
        {
            if (
                Attr(g, "data-id") is not string id
                || !Has(g, "node")
                || Center(g) is not (double x, double y)
                || g.Elements().FirstOrDefault() is not XElement shape
            )
                continue;
            double w = Num(shape, "width"),
                h = Num(shape, "height");
            switch (shape.Name.LocalName)
            {
                case "path":
                    paths.Add(Attr(shape, "d") ?? "");
                    ids.Add(id);
                    break;
                case "circle":
                    w = h = 2 * Num(shape, "r");
                    break;
                case "ellipse":
                    w = 2 * Num(shape, "rx");
                    h = 2 * Num(shape, "ry");
                    break;
                case "polygon":
                    foreach (string point in (Attr(shape, "points") ?? "").Split(' '))
                        if (
                            point.Split(',') is [var px, var py]
                            && double.TryParse(px, out var dx)
                            && double.TryParse(py, out var dy)
                        )
                        {
                            w = Math.Max(w, 2 * Math.Abs(dx));
                            h = Math.Max(h, 2 * Math.Abs(dy));
                        }
                    break;
            }
            scene.Nodes[id] = [x, y, w > 0 ? w : 130, h > 0 ? h : 50];
        }
        if (paths.Count == 0)
            return;
        var bounds = Naiad.Query(new { op = "bounds", paths }).Deserialize<double[][]>()!;
        for (int i = 0; i < bounds.Length; i++)
            if (bounds[i].All(v => v > 0))
                bounds[i].CopyTo(scene.Nodes[ids[i]], 2);
    }

    // Keep complex routes and unsupported shapes in the original renderer.
    private static Drawing? TryLayout(
        XElement root,
        XElement[] groups,
        Scene scene,
        string source,
        Dictionary<string, (double, double)> positions,
        bool bloom,
        string? bg,
        string[] warnings
    )
    {
        if (
            new[] { "subgraph", "linkStyle", "classDef", "click ", "---", "%%{", "@{" }.Any(
                source.Contains
            )
        )
            return null;
        var nodes = new SortedDictionary<string, Box>(StringComparer.Ordinal);
        var labels = new Dictionary<string, string>();
        var edgeIds = new List<string>();
        var line = "#65677a";
        foreach (var g in groups)
        {
            string key = Attr(g, "data-id") ?? "";
            if (Has(g, "edgePaths") && !bloom)
                line = Attr(g, "stroke") ?? line;
            if (Has(g, "edge"))
            {
                if (
                    !Has(g, "edge-pattern-solid")
                    || !Has(g, "edge-thickness-normal")
                    || g.Elements().Count(c => Has(c, "marker")) != 1
                )
                    return null;
                edgeIds.Add(key);
            }
            if (Has(g, "edgeLabel"))
            {
                var text = g.Elements().FirstOrDefault(c => c.Name.LocalName == "text");
                if (text == null || text.HasElements)
                    return null;
                labels[key] = text.Value;
            }
            if (!Has(g, "node"))
                continue;
            if (
                g.Elements().ToArray() is not [var shape, var t]
                || t.Name.LocalName != "text"
                || t.HasElements
                || Center(g) is not (double x, double y)
            )
                return null;
            bool diamond =
                (shape.Name.LocalName == "polygon" || Attr(shape, "d")?.Count(c => c == 'Q') == 4)
                && source.Contains(key + "{");
            if (!diamond && shape.Name.LocalName != "rect")
                return null;
            bool pill = Num(shape, "rx") > 16;
            string fill = Attr(shape, "fill") ?? "#f0f1fe",
                stroke = Attr(shape, "stroke") ?? "#6a6fdc",
                ink = Attr(t, "fill") ?? Attr(g.Parent!, "fill") ?? "#222";
            if (bloom)
            {
                double mid = Num(root, "width") / 2;
                var colors =
                    diamond ? ("#fff3d8", "#e7a138", "#894e0e")
                    : pill ? ("#eee8ff", "#8960ed", "#5834af")
                    : x < mid - 10 ? ("#dff8ee", "#30b38b", "#14664f")
                    : x > mid + 10 ? ("#ffe8ed", "#ed768c", "#a83953")
                    : ("#e3efff", "#5797ef", "#2459a4");
                if (fill == "#f0f1fe")
                    fill = colors.Item1;
                if (stroke == "#6a6fdc")
                    stroke = colors.Item2;
                if (Attr(t, "fill") == null)
                    ink = colors.Item3;
            }
            double width = diamond
                ? Math.Max(t.Value.EnumerateRunes().Count() * 16 + 44, 168)
                : Math.Max(Num(shape, "width", 160) + 16, 176);
            nodes[key] = new(
                key,
                t.Value,
                diamond ? "diamond"
                    : pill ? "pill"
                    : "box",
                width,
                diamond ? 88 : 48,
                fill,
                stroke,
                ink
            )
            {
                X = x,
                Y = y,
            };
        }
        if (
            nodes.Count == 0
            || edgeIds.Count != scene.Edges.Count
            || positions.Keys.Except(nodes.Keys).Any()
        )
            return null;
        var dir = Regex.Match(source, @"(?m)^\s*(?:graph|flowchart)\b[ \t]*(\w*)");
        if (!dir.Success)
            return null;
        string way = dir.Groups[1].Value;
        bool horiz = way is "LR" or "RL";
        var levels = nodes.Values.GroupBy(n => horiz ? n.X : n.Y).OrderBy(g => g.Key).ToArray();
        var rank = new Dictionary<string, int>();
        double top = 0;
        for (int i = 0; i < levels.Length; i++)
        {
            double h = levels[i].Max(n => n.H);
            foreach (var n in levels[i])
            {
                rank[n.Key] = i;
                if (bloom)
                {
                    n.X *= 1.55;
                    if (!horiz)
                        n.Y = top + h / 2;
                }
                if (positions.TryGetValue(n.Key, out var point))
                    (n.X, n.Y) = point;
            }
            top += h + 54;
        }
        var seen = new HashSet<(string, string)>();
        var canvas = new Canvas(line, bg, true);
        var routing =
            positions.Count > 0
                ? new Routing(nodes.Values.Select(n => new Routing.Box(n.Key, n.X, n.Y, n.W, n.H)))
                : null;
        for (int i = 0; i < scene.Edges.Count; i++)
        {
            var e = scene.Edges[i];
            if (
                !nodes.TryGetValue(e[0], out var a)
                || !nodes.TryGetValue(e[1], out var b)
                || a == b
            )
                return null;
            var label = labels.GetValueOrDefault(edgeIds[i], "");
            if (
                positions.Count == 0
                && (
                    !seen.Add((a.Key, b.Key))
                    || label.EnumerateRunes().Count() > 9
                    || rank[b.Key] - rank[a.Key] != (way is "RL" or "BT" ? -1 : 1)
                )
            )
                return null;
            var (path, x, y, probe) = Route(a, b, horiz, routing != null);
            if (routing?.Detour(a.Key, b.Key, probe) is { } bypass)
            {
                path = "M" + string.Join("L", bypass.Points.Select(p => $"{p[0]} {p[1]}"));
                foreach (var point in bypass.Points)
                    canvas.Include(point[0], point[1]);
                x = bypass.Label[0];
                y = bypass.Label[1];
                if (label.Length > 0)
                    canvas.Include(x, y, label.EnumerateRunes().Count() * 4 + 7, 11);
            }
            canvas.Edge(a.Key, b.Key, path);
            if (label.Length > 0)
                canvas.Caption(label, x, y, label.EnumerateRunes().Count() * 4 + 7, b.Fill, b.Ink);
        }
        foreach (var n in nodes.Values)
            canvas.Node(n.Key, n.Text, n.Shape, n.X, n.Y, n.W, n.H, n.Fill, n.Stroke, n.Ink);
        return canvas.Finish(warnings);
    }

    private static (string, double, double, double[][]) Route(
        Box a,
        Box b,
        bool horizontal,
        bool pinned
    )
    {
        double x = a.X,
            y = a.Y,
            u = b.X,
            v = b.Y,
            dx = u - x,
            dy = v - y;
        double sx = Math.CopySign(1, dx),
            sy = Math.CopySign(1, dy);
        double s = y + sy * a.H / 2,
            t = v - sy * b.H / 2,
            l = x + sx * a.W / 2,
            r = u - sx * b.W / 2;
        double mid = (s + t) / 2;
        if (
            Math.Abs(dy) < 1
            || ((horizontal || Math.Abs(dy) < (a.H + b.H) / 2) && Math.Abs(dx) > (a.W + b.W) / 2)
        )
        {
            double m = (l + r) / 2;
            return (
                $"M{l} {y} C{m} {y} {m} {v} {r} {v}",
                m,
                (y + v) / 2,
                pinned
                    ? Routing.Probe(
                        [
                            [l, y],
                            [r, v],
                        ],
                        true,
                        "smooth"
                    )
                    : []
            );
        }
        if (a.Shape == "diamond" && (u - l) * sx > 14 && (t - y) * sy > 14)
            return (
                $"M{l} {y} H{u - 12 * sx} Q{u} {y} {u} {y + 12 * sy} V{t}",
                (l + u) / 2,
                y - 16,
                pinned
                    ?
                    [
                        [l, y],
                        [u, y],
                        [u, t],
                    ]
                    : []
            );
        if (Math.Abs(dx) > 30 && (t - s) * sy > 42)
            return (
                $"M{x} {s} V{mid - sy * 10} Q{x} {mid} {x + sx * 10} {mid} H{u - sx * 10} Q{u} {mid} {u} {mid + sy * 10} V{t}",
                (x + u) / 2,
                mid,
                pinned
                    ?
                    [
                        [x, s],
                        [x, mid],
                        [u, mid],
                        [u, t],
                    ]
                    : []
            );
        return (
            $"M{x} {s} C{x} {mid} {u} {mid} {u} {t}",
            (x + u) / 2,
            mid,
            pinned
                ? Routing.Probe(
                    [
                        [x, s],
                        [u, t],
                    ],
                    false,
                    "smooth"
                )
                : []
        );
    }
}
