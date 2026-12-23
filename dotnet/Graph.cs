namespace Kermode;

internal sealed class Graph
{
    private sealed record Style(
        string Shape,
        string? Fill = null,
        string? Stroke = null,
        string? Text = null
    )
    {
        public Style Apply(string[] args)
        {
            Style value = this;
            for (int i = 0; i < args.Length; i += 2)
            {
                if (i + 1 == args.Length)
                    throw Error($"Missing value for '{args[i]}'");
                string color = Color(args[i + 1]);
                value = args[i] switch
                {
                    "fill" => value with { Fill = color },
                    "stroke" => value with { Stroke = color },
                    "text" => value with { Text = color },
                    _ => throw Error($"Unknown property '{args[i]}'. Use fill, stroke or text"),
                };
            }
            return value;
        }
    }

    private sealed class Node(string key)
    {
        public string Key = key,
            Label = key;
        public bool Defined;
        public Style Style = new("box");
        public double Width,
            Height;
        public double[]? Position;
        public double[] Center = [];

        public double[] Port(double[] p)
        {
            double dx = p[0] - Center[0],
                dy = p[1] - Center[1],
                u = 2 * Math.Abs(dx) / Width,
                v = 2 * Math.Abs(dy) / Height;
            double factor = Math.Max(
                0.00001,
                Style.Shape switch
                {
                    "diamond" => u + v,
                    "circle" => Math.Sqrt(u * u + v * v),
                    _ => Math.Max(u, v),
                }
            );
            return [Center[0] + dx / factor, Center[1] + dy / factor];
        }
    }

    private sealed record Edge(Node A, Node B, string Text, bool Dashed);

    private readonly Dictionary<string, Node> nodes = [];
    private readonly Dictionary<string, Style> components = [];
    private readonly List<Edge> edges = [];
    private string direction = "TB";
    private string? line;
    private double? gap;
    private int columns;

    private Node Ensure(string id)
    {
        if (nodes.TryGetValue(id, out var existing))
            return existing;
        if (nodes.Count >= 500)
            throw Error("A flow can have up to 500 nodes");
        return nodes[id] = new Node(Id(id));
    }

    private Node Get(string id) =>
        nodes.GetValueOrDefault(id)
        ?? throw Error($"Unknown node '{id}'. Define it before styling or placing it");

    private static bool Shape(string name) =>
        name is "box" or "node" or "pill" or "circle" or "database" or "diamond";

    public void Parse(string[] t)
    {
        switch (t)
        {
            case [_, "->" or "=>", ..]:
                var from = Ensure(t[0]);
                for (int i = 1; i < t.Length; )
                {
                    var op = t[i++];
                    if (op is not ("->" or "=>") || i >= t.Length)
                        throw Error("Expected an arrow and a node");
                    var to = Ensure(t[i++]);
                    var label = i < t.Length && t[i].StartsWith('"') ? Label(t[i++]) : "";
                    if (edges.Count >= 1000)
                        throw Error("A flow can have up to 1000 edges");
                    edges.Add(new(from, to, label, op == "=>"));
                    from = to;
                }
                break;
            case ["layout", "grid", var cols]:
                columns = Count(cols, 500);
                break;
            case ["layout", var dir]:
                columns = 0;
                direction = dir switch
                {
                    "up" => "BT",
                    "down" => "TB",
                    "left" => "RL",
                    "right" => "LR",
                    _ => throw Error("Choose down, up, left, right or grid N"),
                };
                break;
            case ["gap", var distance]:
                gap = Number(distance, 10, 1000);
                break;
            case ["links", var color]:
                line = Color(color);
                break;
            case ["place", var key, var x, var y]:
                Get(key).Position = [Coord(x), Coord(y)];
                break;
            case ["style", var key, _, ..]:
                var target = Get(key);
                target.Style = target.Style.Apply(t[2..]);
                break;
            case ["component", var name, var shape, ..]:
                if (
                    Shape(name)
                    || name is "layout" or "component" or "style" or "place" or "gap" or "links"
                    || components.ContainsKey(name)
                )
                    throw Error($"Component name '{name}' is already in use");
                if (!Shape(shape))
                    throw Error("Choose box, pill, diamond, circle or database");
                components[Id(name)] = new Style(shape).Apply(t[3..]);
                break;
            case [var kind, var key, ..]:
                var component = Shape(kind)
                    ? new Style(kind)
                    : components.GetValueOrDefault(kind)
                        ?? throw Error($"Unknown shape or component '{kind}'");
                var node = Ensure(key);
                if (node.Defined)
                    throw Error($"Duplicate node '{key}'");
                bool named = t.Length > 2 && t[2].StartsWith('"');
                node.Label = named ? Label(t[2]) : key;
                var s = component.Apply(t[(named ? 3 : 2)..]);
                node.Style = new(
                    s.Shape,
                    node.Style.Fill ?? s.Fill,
                    node.Style.Stroke ?? s.Stroke,
                    node.Style.Text ?? s.Text
                );
                node.Defined = true;
                break;
            default:
                throw Error("Expected a shape, component, layout, style, place or connection");
        }
    }

    private sealed record Metrics(
        double[] widths,
        string?[] inks,
        string fill,
        string stroke,
        string ink,
        string line
    );

    private sealed record Route(double[][] points, double[]? label);

    private sealed record Plan(Dictionary<string, double[]> nodes, Dictionary<string, Route> edges);

    public Drawing Render(string theme)
    {
        if (nodes.Count == 0)
            throw Error("Add a node or a connection, e.g. Start -> Finish");
        bool bloom = theme == "bloom";
        var list = nodes.Values.ToArray();
        var metrics = Naiad
            .Query(
                new
                {
                    op = "metrics",
                    theme = bloom ? null : theme,
                    labels = list.Select(n => new object[] { n.Label, 16 })
                        .Concat(edges.Select(e => new object[] { e.Text, 14 })),
                    fills = list.Select(n => n.Style.Fill),
                }
            )
            .Deserialize<Metrics>()!;
        for (int i = 0; i < list.Length; i++)
        {
            var node = list[i];
            double size = metrics.widths[i],
                d = Math.Max(size + 36, 82);
            (node.Width, node.Height) = node.Style.Shape switch
            {
                "diamond" => (Math.Max(size * 1.7 + 44, 150), 94d),
                "circle" => (d, d),
                "database" => (Math.Max(size + 48, 145), 76d),
                _ => (Math.Max(size + 50, 142), 50d),
            };
        }
        var layoutEdges = edges.Select(
            (e, i) =>
                new object?[]
                {
                    i.ToString(),
                    e.A.Key,
                    e.B.Key,
                    e.Text.Length > 0 ? metrics.widths[list.Length + i] + 18 : null,
                    26,
                }
        );
        var plan = Naiad
            .Query(
                new
                {
                    op = "layout",
                    dir = direction,
                    node = gap ?? 58,
                    rank = gap ?? 64,
                    edge = 16,
                    nodes = list.Select(n => new object[] { n.Key, n.Width, n.Height }),
                    edges = columns == 0 ? layoutEdges : [],
                }
            )
            .Deserialize<Plan>()!;
        double w = list.Max(n => n.Width),
            h = list.Max(n => n.Height);
        for (int i = 0; i < list.Length; i++)
        {
            var n = list[i];
            n.Center =
                n.Position
                ?? (
                    columns == 0
                        ? plan.nodes[n.Key]
                        :
                        [
                            w / 2 + i % columns * (w + (gap ?? 58)),
                            h / 2 + i / columns * (h + (gap ?? 64)),
                        ]
                );
        }
        string? bg = theme.Contains("dark") ? "#191c2b" : null;
        var canvas = new Canvas(line ?? metrics.line, bg, false);
        for (int i = 0; i < edges.Count; i++)
        {
            var (a, b, text, dashed) = edges[i];
            var auto = columns == 0 && a.Position == null && b.Position == null;
            var route = auto ? plan.edges.GetValueOrDefault(i.ToString()) : null;
            var path = route?.points;
            if (path == null || path.Length < 2)
            {
                double x = a.Center[0] + a.Width / 2 + 36,
                    y = a.Center[1] - a.Height / 2 - 36;
                path =
                    a == b
                        ?
                        [
                            [x, a.Center[1]],
                            [x, y],
                            [a.Center[0], y],
                        ]
                        : [b.Center, a.Center];
            }
            path[0] = a.Port(path[0]);
            path[^1] = b.Port(path[^1]);
            foreach (var p in path)
                canvas.Include(p[0], p[1]);
            canvas.Edge(
                a.Key,
                b.Key,
                "M" + string.Join("L", path.Select(p => $"{p[0]} {p[1]}")),
                dashed
            );
            if (text.Length == 0)
                continue;
            var pos =
                route?.label
                ?? (
                    a == b
                        ? path[1]
                        : [(path[0][0] + path[^1][0]) / 2, (path[0][1] + path[^1][1]) / 2]
                );
            canvas.Caption(
                text,
                pos[0],
                pos[1],
                metrics.widths[list.Length + i] / 2 + 8,
                bg ?? "#ffffff",
                metrics.ink
            );
        }
        for (int i = 0; i < list.Length; i++)
        {
            var n = list[i];
            var s = n.Style;
            var (fill, stroke, ink) = !bloom
                ? (metrics.fill, metrics.stroke, metrics.ink)
                : s.Shape switch
                {
                    "pill" or "circle" => ("#eee8ff", "#8960ed", "#5834af"),
                    "diamond" => ("#fff3d8", "#e7a138", "#894e0e"),
                    "database" => ("#dff8ee", "#30b38b", "#14664f"),
                    _ => ("#e3efff", "#5797ef", "#2459a4"),
                };
            canvas.Node(
                n.Key,
                n.Label,
                s.Shape,
                n.Center[0],
                n.Center[1],
                n.Width,
                n.Height,
                s.Fill ?? fill,
                s.Stroke ?? stroke,
                s.Text ?? metrics.inks[i] ?? ink
            );
        }
        return canvas.Finish([]);
    }
}
