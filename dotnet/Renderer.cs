namespace Kermode;

internal sealed class Scene
{
    public Dictionary<string, double[]> Nodes { get; } = [];
    public List<string[]> Edges { get; } = [];
}

internal sealed record Drawing(
    string Svg,
    string Kind,
    string? Background,
    bool Placeable,
    Scene Scene,
    string[] Warnings
)
{
    public List<Tour> Tours { get; } = [];
    public List<ArrowEdit> Arrows { get; } = [];
}

internal static class Renderer
{
    public static readonly string[] Themes =
    [
        "bloom",
        "default",
        "dark",
        "redux-color",
        "redux",
        "redux-dark",
        "redux-dark-color",
        "classic",
        "classic-dark",
        "forest",
        "neutral",
        "base",
        "neo",
        "neo-dark",
    ];

    public static Drawing Draw(string source, string theme)
    {
        if (!Themes.Contains(theme))
            throw Error($"Unknown theme '{theme}'. Try kermode themes.");
        string[] lines = source.TrimStart('\ufeff').ReplaceLineEndings("\n").Split('\n');
        int index = Array.FindIndex(
            lines,
            s => Clean(s).StartsWith("walkthrough ") && Clean(s)[12..].TrimStart().StartsWith('"')
        );
        string[] diagram = index < 0 ? lines : lines[..index];
        var header =
            diagram.Select(s => s.Trim()).FirstOrDefault(s => s.Length > 0 && !s.StartsWith("//"))
            ?? "";
        var d = Regex.IsMatch(header, @"^kermode(\s|$)")
            ? Native(diagram, theme)
            : Mermaid.Render(string.Join('\n', diagram), theme);
        if (index >= 0)
        {
            if (d.Kind != "flowchart")
                throw Error("Walkthroughs need a Kermode flow or Mermaid flowchart");
            Walkthrough.Compile(lines, index, d);
        }
        return d;
    }

    private static Drawing Native(string[] lines, string theme)
    {
        var rows = lines
            .Select(
                (s, i) =>
                {
                    List<int> ends = [];
                    return (Line: i + 1, Words: At(i + 1, () => Tokens(s, ends)), Ends: ends);
                }
            )
            .Where(row => row.Words.Length > 0)
            .ToArray();
        var (line, header, _) = rows[0];
        if (header is ["kermode", "sequence" or "bar" or "line" or "timeline" or "pie"])
            return Mermaid.Render(
                Charts.Convert(header[1], rows.Skip(1).Select(r => (r.Line, r.Words))),
                theme
            );
        if (header is not (["kermode"] or ["kermode", "flow"]))
            throw Error($"Line {line}: Choose kermode flow, sequence, pie, timeline, bar or line");
        var graph = new Graph();
        foreach (var row in rows.Skip(1))
            At(
                row.Line,
                () =>
                {
                    graph.Parse(row.Words, row.Line, row.Ends);
                    return true;
                }
            );
        return graph.Render(theme);
    }
}

// Both syntax frontends use the same SVG primitives. Coordinates are node centers.
internal sealed class Canvas(string line, string? background, bool mermaid)
{
    private readonly StringBuilder edges = new(),
        markers = new(),
        labels = new(),
        nodes = new();
    private double left = double.PositiveInfinity,
        right = double.NegativeInfinity,
        top = double.PositiveInfinity,
        bottom = double.NegativeInfinity;
    public Scene Scene { get; } = new();

    public void Include(double x, double y, double dx = 0, double dy = 0)
    {
        left = Math.Min(left, x - dx);
        right = Math.Max(right, x + dx);
        top = Math.Min(top, y - dy);
        bottom = Math.Max(bottom, y + dy);
    }

    public void Edge(string a, string b, string path, ArrowStyle? style = null)
    {
        Scene.Edges.Add([a, b, path]);
        if (mermaid)
        {
            edges.Append(
                $"<path d=\"{path}\" fill=\"none\" stroke=\"{Escape(line)}\" stroke-width=\"1.8\" marker-end=\"url(#tip)\"/>"
            );
            return;
        }
        ArgumentNullException.ThrowIfNull(style);
        string color = Escape(style.Color ?? line);
        var dash = style.Pattern switch
        {
            "dashed" =>
                $" stroke-dasharray=\"{Math.Max(6, style.Width * 2)} {Math.Max(5, style.Width)}\"",
            "dotted" =>
                $" stroke-linecap=\"round\" stroke-dasharray=\"0.1 {Math.Max(5, style.Width * 2)}\"",
            _ => "",
        };
        string end = style.Head == "none" ? "" : " marker-end=\"url(#arrow)\"";
        if (
            style.Head != "none"
            && (style.Head != "arrow" || style.Color != line || style.Width > 2)
        )
        {
            string id = $"arrow{Scene.Edges.Count}";
            string shape = style.Head switch
            {
                "open" =>
                    $"<path d=\"M1 1L9 5L1 9\" fill=\"none\" stroke=\"{color}\" stroke-width=\"1.5\"/>",
                "diamond" => $"<path d=\"M0 5L5 0L10 5L5 10Z\" fill=\"{color}\"/>",
                "circle" => $"<circle cx=\"5\" cy=\"5\" r=\"5\" fill=\"{color}\"/>",
                _ => $"<path d=\"M0 0L10 5L0 10L2 5Z\" fill=\"{color}\"/>",
            };
            double size = Math.Max(10, 6 + style.Width * 2);
            markers.Append(
                $"<marker id=\"{id}\" viewBox=\"0 0 10 10\" markerUnits=\"userSpaceOnUse\" markerWidth=\"{size}\" markerHeight=\"{size}\" refX=\"9\" refY=\"5\" orient=\"auto\">{shape}</marker>"
            );
            end = $" marker-end=\"url(#{id})\"";
        }
        edges.Append(
            $"<path d=\"{path}\" stroke=\"{color}\"{dash} fill=\"none\" stroke-width=\"{style.Width}\" stroke-linejoin=\"round\"{end}/>"
        );
    }

    public void Caption(string text, double x, double y, double w, string fill, string ink)
    {
        if (!mermaid)
            Include(x, y, w, 13);
        var h = mermaid ? 11 : 12;
        (mermaid ? edges : labels).Append(
            $"<g transform=\"translate({x},{y})\"><rect x=\"{-w}\" y=\"{-h}\" width=\"{2 * w}\" height=\"{2 * h}\" rx=\"6\" fill=\"{Escape(fill)}\"/><text y=\"5\" font-size=\"14\" fill=\"{Escape(ink)}\">{Escape(text)}</text></g>"
        );
    }

    public void Node(
        string id,
        string label,
        string shape,
        double x,
        double y,
        double width,
        double height,
        string fill,
        string stroke,
        string ink
    )
    {
        double w = width / 2,
            h = height / 2;
        Include(x, y, w, h);
        Scene.Nodes[id] = [x, y, width, height];
        var join = mermaid ? "" : " stroke-linejoin=\"round\"";
        nodes.Append(
            $"<g data-id=\"{Escape(id)}\" transform=\"translate({x},{y})\" fill=\"{Escape(fill)}\" stroke=\"{Escape(stroke)}\" stroke-width=\"1.8\"{join}>"
        );
        nodes.Append(
            shape switch
            {
                "circle" => $"<circle r=\"{w}\"/>",
                "diamond" when mermaid =>
                    $"<path stroke-linejoin=\"round\" d=\"M0 -{h} L{w} 0 L0 {h} L-{w} 0Z\"/>",
                "diamond" => $"<path d=\"M0 -{h}L{w} 0L0 {h}L-{w} 0Z\"/>",
                "database" =>
                    $"<path d=\"M-{w} -28 A{w} 10 0 0 1 {w} -28 V28 A{w} 10 0 0 1 -{w} 28 Z M-{w} -28 A{w} 10 0 0 0 {w} -28\"/>",
                _ =>
                    $"<rect x=\"-{w}\" y=\"-{h}\" width=\"{width}\" height=\"{height}\" rx=\"{(shape == "pill" ? h : 10)}\"/>",
            }
        );
        nodes.Append(
            $"<text y=\"5.5\" fill=\"{Escape(ink)}\" stroke=\"none\">{Escape(label)}</text></g>"
        );
    }

    public Drawing Finish(string[] warnings)
    {
        int pad = mermaid ? 20 : 24;
        double x = left - pad,
            y = top - pad,
            w = right + pad - x,
            h = bottom + pad - y;
        var bg =
            background == null
                ? ""
                : $"<rect x=\"{x}\" y=\"{y}\" width=\"{w}\" height=\"{h}\" fill=\"{background}\"/>";
        var svg = $"""
            <svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="{x} {y} {w} {h}" role="img" font-family="Arial, sans-serif" font-size="16" font-weight="{(
                mermaid ? "600" : "bold"
            )}" text-anchor="middle">{bg}<defs><marker id="{(
                mermaid ? "tip" : "arrow"
            )}" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto"><path d="M0 0L10 5L0 10L2 5Z" fill="{Escape(
                line
            )}"/></marker>{markers}</defs>{edges}{labels}{nodes}</svg>
            """;
        return new(svg, "flowchart", background, true, Scene, warnings);
    }
}
