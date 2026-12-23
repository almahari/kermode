namespace Kermode;

// UTF-16 columns delimit only the options for one link, even in a chain.
internal sealed record ArrowEdit(int Line, int Start, int End, string Label, ArrowStyle Style);

internal sealed record ArrowStyle(
    string? Curve = null,
    double? Radius = null,
    string? Color = null,
    double Width = 1.8,
    string Pattern = "solid",
    string Head = "arrow",
    bool Both = false
)
{
    public ArrowStyle With(string key, string value) =>
        key switch
        {
            "curve" => this with
            {
                Curve = value is "auto" or "straight" or "smooth" or "step" or "rounded"
                    ? value
                    : throw Error("Choose curve auto, straight, smooth, step or rounded"),
            },
            "radius" => this with { Radius = Number(value, 0, 200) },
            "color" => this with { Color = Syntax.Color(value) },
            "width" => this with { Width = Number(value, 0.5, 10) },
            "pattern" => this with
            {
                Pattern = value is "solid" or "dashed" or "dotted"
                    ? value
                    : throw Error("Choose pattern solid, dashed or dotted"),
            },
            "head" => this with
            {
                Head = value is "arrow" or "open" or "diamond" or "circle" or "none"
                    ? value
                    : throw Error("Choose head arrow, open, diamond, circle or none"),
            },
            _ => throw Error(
                $"Unknown arrow option '{key}'. Use curve, radius, color, width, pattern or head"
            ),
        };

    public string Path(double[][] points, bool horizontal, bool loop)
    {
        static string XY(double[] p) => $"{p[0]} {p[1]}";
        if (Curve is "auto" or "straight")
            return "M" + string.Join("L", points.Select(XY));

        // Keep the layout engine's label lanes and intermediate points.
        // Split diagonal runs along the flow axis, including reverse routes.
        int axis = horizontal ? 0 : 1;
        // A self-loop already follows the node outline. Smooth its turns
        // with the largest arcs that fit, keeping the two ports distinct.
        bool spline = Curve == "smooth" && !loop;
        List<double[]> corners = [points[0]];
        var path = new StringBuilder("M" + XY(points[0]));
        for (int i = 1; i < points.Length; i++)
        {
            var a = points[i - 1];
            var b = points[i];
            if (a[0] != b[0] && a[1] != b[1])
            {
                double[] c = [.. a],
                    d = [.. b];
                c[axis] = d[axis] = (a[axis] + b[axis]) / 2;
                if (spline)
                {
                    path.Append($"C{XY(c)} {XY(d)} {XY(b)}");
                    continue;
                }
                corners.Add(c);
                corners.Add(d);
            }
            if (spline)
                path.Append($"L{XY(b)}");
            else if (a[0] != b[0] || a[1] != b[1])
                corners.Add(b);
        }
        if (spline)
            return path.ToString();

        for (int i = 1; i < corners.Count - 1; i++)
        {
            var a = corners[i - 1];
            var b = corners[i];
            var c = corners[i + 1];
            double before = Math.Abs(a[0] - b[0]) + Math.Abs(a[1] - b[1]);
            double after = Math.Abs(c[0] - b[0]) + Math.Abs(c[1] - b[1]);
            double r = Math.Min(before, after) / 2;
            if (Curve == "rounded")
                r = Math.Min(r, Radius ?? 12);
            if (Curve == "step" || r == 0 || a[0] == c[0] || a[1] == c[1])
                path.Append($"L{XY(b)}");
            else
            {
                double[] trim(double[] p) =>
                    [b[0] + Math.Sign(p[0] - b[0]) * r, b[1] + Math.Sign(p[1] - b[1]) * r];
                path.Append($"L{XY(trim(a))}Q{XY(b)} {XY(trim(c))}");
            }
        }
        return path.Append($"L{XY(corners[^1])}").ToString();
    }
}
