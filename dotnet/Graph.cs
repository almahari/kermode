namespace Kermode;

internal sealed partial class Graph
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
        public double[] Center = [0, 0];
        public Node? Parent;
        public Frame? Frame;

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
                    "hexagon" => Math.Max(v, u + v * 36 / Width),
                    "circle" => Math.Sqrt(u * u + v * v),
                    _ => Math.Max(u, v),
                }
            );
            double x = dx / factor,
                y = dy / factor;
            if (Style.Shape == "document" && y > 20)
            {
                // Match the two quadratic waves along the document's bottom edge.
                double lo = 0,
                    hi = 1;
                for (int i = 0; i < 18; i++)
                {
                    double t = (lo + hi) / 2,
                        r = 2 * x * t / Width;
                    if (y * t > 26 - 24 * r * (1 - Math.Abs(r)))
                        hi = t;
                    else
                        lo = t;
                }
                x *= hi;
                y *= hi;
            }
            return [Center[0] + x, Center[1] + y];
        }
    }

    private sealed record Edge(Node A, Node B, ArrowEdit Edit)
    {
        public string Text => Edit.Label;
    }

    private readonly Dictionary<string, Node> nodes = [];
    private readonly Dictionary<string, Style> components = [];
    private readonly Dictionary<string, string> fileLinks = [];
    private readonly List<Edge> edges = [];
    private string direction = "TB";
    private ArrowStyle defaults = new(Curve: "auto", Radius: 12);
    private double? gap;
    private int columns;

    private Node Ensure(string id)
    {
        if (nodes.TryGetValue(id, out var existing))
            return existing;
        if (nodes.Count >= 500)
            throw Error("A flow can have up to 500 nodes");
        return nodes[id] = new Node(Id(id)) { Parent = stack.Count > 0 ? stack.Peek() : null };
    }

    private Node Get(string id) =>
        nodes.GetValueOrDefault(id)
        ?? throw Error($"Unknown node '{id}'. Define it before styling or placing it");

    private static bool ReservedShape(string name) =>
        name is "box" or "node" or "pill" or "circle" or "database" or "diamond";

    // Older diagrams can already have components with these names.
    private static bool Shape(string name) =>
        ReservedShape(name) || name is "document" or "hexagon" or "subroutine";

    private static bool IsArrow(string token) =>
        token is "->" or "=>" or "-.->" or "==>" or "<->" or "<-->";

    public void Parse(string[] t, int number, List<int> ends)
    {
        switch (t)
        {
            case [_, var first, ..] when IsArrow(first):
                var from = Ensure(t[0]);
                for (int i = 1; i < t.Length; )
                {
                    var op = t[i++];
                    if (!IsArrow(op) || i >= t.Length)
                        throw Error("Expected ->, =>, -.->, ==> or <-> followed by a node");
                    var to = Ensure(t[i++]);
                    var label = i < t.Length && t[i].StartsWith('"') ? Label(t[i++]) : "";
                    if (edges.Count >= 1000)
                        throw Error("A flow can have up to 1000 edges");
                    int start = ends[i - 1];
                    var style = op switch
                    {
                        "=>" => new ArrowStyle(Pattern: "dashed"),
                        "-.->" => new ArrowStyle(Pattern: "dotted"),
                        "==>" => new ArrowStyle(Width: 4),
                        "<->" or "<-->" => new ArrowStyle(Both: true),
                        _ => new ArrowStyle(),
                    };
                    while (i < t.Length && !IsArrow(t[i]))
                    {
                        string key = t[i++];
                        if (i == t.Length || IsArrow(t[i]))
                            throw Error($"Missing value for arrow option '{key}'");
                        style = style.With(key, t[i++]);
                    }
                    edges.Add(new(from, to, new(number, start, ends[i - 1], label, style)));
                    from = to;
                }
                break;
            case ["group" or "layer", _, .., "{"]:
                OpenFrame(t, number);
                break;
            case ["}"]:
                if (!stack.TryPop(out _))
                    throw Error("Unexpected closing brace");
                break;
            case ["collapse" or "hide", var container] when !components.ContainsKey(t[0]):
                var frame = Get(container).Frame ?? throw Error("Expected a group or layer ID");
                if (t[0] == "collapse")
                    frame.Collapsed = true;
                else
                    frame.Hidden = true;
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
                defaults = defaults.With("color", color);
                break;
            case ["click", var id, var path] when !components.ContainsKey("click"):
                fileLinks[Get(id).Key] = Label(path);
                break;
            case ["curve" or "radius", var value] when !components.ContainsKey(t[0]):
                defaults = defaults.With(t[0], value);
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
                    ReservedShape(name)
                    || name is "layout" or "component" or "style" or "place" or "gap" or "links"
                    || components.ContainsKey(name)
                )
                    throw Error($"Component name '{name}' is already in use");
                if (!Shape(shape))
                    throw Error(
                        "Choose box, pill, diamond, circle, database, document, hexagon or subroutine"
                    );
                components[Id(name)] = new Style(shape).Apply(t[3..]);
                break;
            case [var kind, var key, ..]:
                var component =
                    components.GetValueOrDefault(kind)
                    ?? (
                        Shape(kind)
                            ? new Style(kind)
                            : throw Error($"Unknown shape or component '{kind}'")
                    );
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
                node.Parent = stack.Count > 0 ? stack.Peek() : null;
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

    private static double[][] DirectRoute(Node a, Node b, bool horizontal, bool bent)
    {
        if (a == b)
        {
            double x = a.Center[0] + a.Width / 2 + 36,
                y = a.Center[1] - a.Height / 2 - 36;
            double[] right = [x, a.Center[1]],
                top = [a.Center[0], y];
            // The first and last points become ports on the node boundary.
            return bent ? [right, right, [x, y], top, top] : [right, [x, y], top];
        }
        if (!bent)
            return [b.Center, a.Center];
        return horizontal
            ?
            [
                [b.Center[0], a.Center[1]],
                [a.Center[0], b.Center[1]],
            ]
            :
            [
                [a.Center[0], b.Center[1]],
                [b.Center[0], a.Center[1]],
            ];
    }

    public Drawing Render(string theme)
    {
        if (stack.TryPeek(out var unclosed))
            throw Error($"Line {unclosed.Frame!.Line}: missing closing brace for '{unclosed.Key}'");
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
                _ when node.Frame != null => (Math.Max(size * 2 + 76, 166), 52d),
                "diamond" => (Math.Max(size * 1.7 + 44, 150), 94d),
                "circle" => (d, d),
                "database" => (Math.Max(size + 48, 145), 76d),
                "document" => (Math.Max(size + 50, 142), 64d),
                "hexagon" => (Math.Max(size + 72, 150), 60d),
                "subroutine" => (Math.Max(size + 68, 150), 54d),
                _ => (Math.Max(size + 50, 142), 50d),
            };
        }
        string? bg = theme.Contains("dark") ? "#191c2b" : null;
        string line = defaults.Color ?? metrics.line;
        var canvas = new Canvas(line, bg, false);
        canvas.Scene.FileLinks = fileLinks;
        bool grouped = frames.Count > 0;
        Plan? plan = null;
        if (grouped)
            LayoutGroups(list, canvas);
        else
        {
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
            plan = Naiad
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
        }
        var routing =
            grouped || list.Any(n => n.Position != null)
                ? new Routing(
                    list.Where(n => Visible(n) == n && n.Frame?.Collapsed != false)
                        .Select(n => new Routing.Box(
                            n.Key,
                            n.Center[0],
                            n.Center[1],
                            n.Width,
                            n.Height
                        ))
                )
                : null;
        List<ArrowEdit> edits = [];
        for (int i = 0; i < edges.Count; i++)
        {
            var (from, to, edit) = edges[i];
            string text = edit.Label;
            var style = edit.Style with
            {
                Curve = edit.Style.Curve ?? defaults.Curve,
                Radius = edit.Style.Radius ?? defaults.Radius,
                Color = edit.Style.Color ?? line,
            };
            edits.Add(edit with { Style = style });
            var a = Visible(from);
            var b = Visible(to);
            if (a == null || b == null || (a == b && (a != from || b != to)))
            {
                canvas.Scene.Edges.Add([from.Key, to.Key, ""]);
                continue;
            }
            var owners = Scope(a, b);
            var auto = !grouped && columns == 0 && a.Position == null && b.Position == null;
            var route = auto ? plan!.edges.GetValueOrDefault(i.ToString()) : null;
            bool horizontal = auto
                ? direction is "LR" or "RL"
                : Math.Abs(a.Center[0] - b.Center[0]) - (a.Width + b.Width) / 2
                    >= Math.Abs(a.Center[1] - b.Center[1]) - (a.Height + b.Height) / 2;
            if (style.Curve == "straight" && a != b && route?.points.Length > 2)
                route = null;
            var path = route?.points is { Length: >= 2 } points
                ? points
                : DirectRoute(a, b, horizontal, style.Curve is "rounded" or "smooth" or "step");
            path[0] = a.Port(path[0]);
            path[^1] = b.Port(path[^1]);
            var detour = routing?.Detour(
                a.Key,
                b.Key,
                Routing.Probe(path, horizontal, style.Curve)
            );
            if (detour is { } bypass)
            {
                path = bypass.Points;
                path[0] = a.Port(path[0]);
                path[^1] = b.Port(path[^1]);
            }
            foreach (var p in path)
                canvas.Include(p[0], p[1]);
            var routeStyle =
                detour != null && style.Curve is "rounded" or "smooth"
                    ? style with
                    {
                        Curve = "rounded",
                        Radius = Math.Min(12, style.Curve == "smooth" ? 12 : style.Radius ?? 12),
                    }
                    : style;
            canvas.Edge(from.Key, to.Key, routeStyle.Path(path, horizontal, a == b), style, owners);
            if (text.Length == 0)
                continue;
            var pos =
                detour?.Label
                ?? route?.label
                ?? (
                    a == b
                        ? path[route == null ? path.Length / 2 : 1]
                        : [(path[0][0] + path[^1][0]) / 2, (path[0][1] + path[^1][1]) / 2]
                );
            canvas.Caption(
                text,
                pos[0],
                pos[1],
                metrics.widths[list.Length + i] / 2 + 8,
                bg ?? "#ffffff",
                metrics.ink,
                owners
            );
        }
        for (int i = 0; i < list.Length; i++)
        {
            var n = list[i];
            if (n.Frame != null || Visible(n) != n)
                continue;
            var s = n.Style;
            var (fill, stroke, ink) = !bloom
                ? (metrics.fill, metrics.stroke, metrics.ink)
                : s.Shape switch
                {
                    "pill" or "circle" => ("#eee8ff", "#8960ed", "#5834af"),
                    "diamond" => ("#fff3d8", "#e7a138", "#894e0e"),
                    "document" => ("#ffecf2", "#dc6790", "#932751"),
                    "hexagon" => ("#e0f6fa", "#2ba5b7", "#116573"),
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
                s.Text ?? metrics.inks[i] ?? ink,
                Scope(n)
            );
        }
        var drawing = canvas.Finish([]);
        drawing.Arrows.AddRange(edits);
        return drawing;
    }
}
