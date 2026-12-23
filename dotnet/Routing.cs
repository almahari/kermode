namespace Kermode;

// Reuse the original layout until a pin puts a shape across a connection.
// Test the two elbows and short orthogonal detours along padded node sides.
internal sealed class Routing(IEnumerable<Routing.Box> boxes)
{
    internal sealed record Box(string Id, double X, double Y, double Width, double Height)
    {
        public double[] Center { get; } = [X, Y];
        public double[] Half { get; } = [Width / 2, Height / 2];

        // Separating axes of a segment and an axis-aligned rectangle.
        public bool Intersects(double[] p, double[] q)
        {
            double dx = q[0] - p[0],
                dy = q[1] - p[1],
                hx = Half[0] + 8,
                hy = Half[1] + 8;
            if (
                Math.Abs((p[0] + q[0]) / 2 - X) > Math.Abs(dx) / 2 + hx
                || Math.Abs((p[1] + q[1]) / 2 - Y) > Math.Abs(dy) / 2 + hy
            )
                return false;
            return Math.Abs(dy * (X - p[0]) - dx * (Y - p[1]))
                <= Math.Abs(dy) * hx + Math.Abs(dx) * hy;
        }
    }

    private readonly Dictionary<string, Box> nodes = boxes
        .OrderBy(n => n.Id, StringComparer.Ordinal)
        .ToDictionary(n => n.Id);

    // Mirror the flow-axis bends used by ArrowStyle.Path and Mermaid.Route.
    // Probe the actual turns, since a diagonal's bounding box includes clear nodes.
    public static double[][] Probe(double[][] points, bool horizontal, string? curve)
    {
        if (curve is not ("smooth" or "rounded" or "step"))
            return points;
        int axis = horizontal ? 0 : 1;
        List<double[]> probe = [points[0]];
        for (int i = 1; i < points.Length; i++)
        {
            var a = points[i - 1];
            var b = points[i];
            if (a[0] != b[0] && a[1] != b[1])
            {
                double[] c = [.. a],
                    d = [.. b];
                c[axis] = d[axis] = (a[axis] + b[axis]) / 2;
                if (curve == "smooth")
                {
                    for (int j = 1; j < 16; j++)
                    {
                        double t = j / 16d,
                            s = 1 - t;
                        double At(int k) =>
                            s * s * s * a[k]
                            + 3 * s * s * t * c[k]
                            + 3 * s * t * t * d[k]
                            + t * t * t * b[k];
                        probe.Add([At(0), At(1)]);
                    }
                }
                else
                {
                    probe.Add(c);
                    probe.Add(d);
                }
            }
            probe.Add(b);
        }
        return probe.ToArray();
    }

    public (double[][] Points, double[] Label)? Detour(string from, string to, double[][] line)
    {
        if (from == to || nodes.Count < 3)
            return null;
        if (!nodes.TryGetValue(from, out var a) || !nodes.TryGetValue(to, out var b))
            return null;
        bool Blocked()
        {
            foreach (var n in nodes.Values)
            {
                if (n.Id == from || n.Id == to)
                    continue;
                for (int i = 1; i < line.Length; i++)
                    if (n.Intersects(line[i - 1], line[i]))
                        return true;
            }
            return false;
        }
        if (!Blocked())
            return null;

        double best = double.PositiveInfinity;
        double[][]? result = null;
        void Consider(double[] first, double[] last, int startAxis, int endAxis)
        {
            double u = first[startAxis] - a.Center[startAxis],
                v = last[endAxis] - b.Center[endAxis];
            if (Math.Abs(u) < a.Half[startAxis] + 12 || Math.Abs(v) < b.Half[endAxis] + 12)
                return;
            var score =
                Math.Abs(u)
                + Math.Abs(v)
                + Math.Abs(first[0] - last[0])
                + Math.Abs(first[1] - last[1]);
            if (score >= best)
                return;
            var p = (double[])a.Center.Clone();
            var q = (double[])b.Center.Clone();
            p[startAxis] += Math.Sign(u) * a.Half[startAxis];
            q[endAxis] += Math.Sign(v) * b.Half[endAxis];
            foreach (var n in nodes.Values)
            {
                if (
                    n.Id != from && n.Intersects(p, first)
                    || n.Id != to && n.Intersects(last, q)
                    || n.Intersects(first, last)
                )
                    return;
            }
            best = score;
            result = startAxis == endAxis ? [p, first, last, q] : [p, first, q];
        }
        double[] elbow = [b.X, a.Y];
        Consider(elbow, elbow, 0, 1);
        elbow = [a.X, b.Y];
        Consider(elbow, elbow, 1, 0);
        // Either elbow is already a shortest route if clear.
        if (result == null)
        {
            for (int axis = 0; axis < 2; axis++)
            {
                if (a.Center[1 - axis] == b.Center[1 - axis])
                    continue;
                void Lane(double at)
                {
                    double[] first = [.. a.Center],
                        last = [.. b.Center];
                    first[axis] = last[axis] = at;
                    Consider(first, last, axis, axis);
                }
                Lane((a.Center[axis] + b.Center[axis]) / 2);
                foreach (var n in nodes.Values)
                {
                    Lane(n.Center[axis] - n.Half[axis] - 24);
                    Lane(n.Center[axis] + n.Half[axis] + 24);
                }
            }
        }
        if (result == null)
            return null;
        // Anchor captions to a real segment, favoring horizontal space.
        var segment = Enumerable
            .Range(1, result.Length - 1)
            .MaxBy(i =>
                Math.Abs(result[i][0] - result[i - 1][0]) * 2
                + Math.Abs(result[i][1] - result[i - 1][1])
            );
        var left = result[segment - 1];
        var right = result[segment];
        return (result, [(left[0] + right[0]) / 2, (left[1] + right[1]) / 2]);
    }
}
