namespace Kermode;

internal sealed record GroupInfo(
    string Id,
    string Label,
    string Kind,
    int Depth,
    bool Collapsed,
    bool Hidden,
    double[] Anchor,
    string[] Members
);

internal sealed partial class Graph
{
    private sealed class Frame(bool layer, int line)
    {
        public bool Layer = layer,
            Collapsed,
            Hidden;
        public int Line = line;
    }

    private readonly List<Node> frames = [];
    private readonly Stack<Node> stack = new();

    private void OpenFrame(string[] t, int line)
    {
        bool layer = t[0] == "layer";
        if (layer && stack.Count > 0)
            throw Error("Layers must be top-level. Use group for nesting");
        if (stack.Count >= 32)
            throw Error("Use at most 32 nested groups");
        if (nodes.ContainsKey(t[1]))
            throw Error($"Duplicate node or container '{t[1]}'");
        var n = Ensure(t[1]);
        bool named = t[2].StartsWith('"');
        if (named)
            n.Label = Label(t[2]);
        n.Style = n.Style.Apply(t[(named ? 3 : 2)..^1]);
        n.Defined = true;
        n.Frame = new Frame(layer, line);
        frames.Add(n);
        stack.Push(n);
    }

    private static IEnumerable<Node> Owners(Node node)
    {
        for (Node? n = node; n != null; n = n.Parent)
            if (n.Frame != null)
                yield return n;
    }

    private static Node? Visible(Node node)
    {
        Node? result = node;
        foreach (var n in Owners(node))
        {
            if (n.Frame!.Hidden)
                return null;
            else if (n.Frame.Collapsed)
                result = n;
        }
        return result;
    }

    private static string[] Scope(Node n, Node? other = null) =>
        (other == null ? Owners(n) : Owners(n).Union(Owners(other))).Select(f => f.Key).ToArray();

    // Same strip and grid layout as src/native/groups.rs. Positions are local
    // until the complete size of each parent is known.
    private static (double Width, double Height) Pack(Node[] items, int cols, double gap)
    {
        if (items.Length == 0)
            return (0, 0);
        double[] widths = new double[Math.Min(cols, items.Length)],
            heights = new double[(items.Length + cols - 1) / cols];
        for (int i = 0; i < items.Length; i++)
        {
            widths[i % cols] = Math.Max(widths[i % cols], items[i].Width);
            heights[i / cols] = Math.Max(heights[i / cols], items[i].Height);
        }
        double Centers(double[] sizes)
        {
            double extent = sizes.Sum() + gap * (sizes.Length - 1),
                pos = -extent / 2;
            for (int i = 0; i < sizes.Length; i++)
            {
                double size = sizes[i];
                sizes[i] = pos + size / 2;
                pos += size + gap;
            }
            return extent;
        }
        double w = Centers(widths),
            h = Centers(heights);
        for (int i = 0; i < items.Length; i++)
            items[i].Center = [widths[i % cols], heights[i / cols]];
        return (w, h);
    }

    private void LayoutGroups(Node[] list, Canvas canvas)
    {
        bool across = direction is "LR" or "RL";
        Node[] Children(Node? parent) =>
            list.Where(n => n.Parent == parent && n.Frame?.Hidden != true).ToArray();
        var minimum = frames.ToDictionary(n => n, n => n.Width);
        foreach (var n in frames.AsEnumerable().Reverse())
        {
            var kids = Children(n);
            var (width, height) = Pack(kids, across ? 1 : Math.Max(1, kids.Length), gap ?? 56);
            foreach (var child in kids)
                child.Center[1] += 13;
            if (!n.Frame!.Collapsed)
            {
                n.Width = Math.Max(n.Width, width + 48);
                n.Height = Math.Max(height + 74, 84);
            }
        }
        var roots = Children(null);
        var layers = roots.Where(n => n.Frame is { Layer: true, Collapsed: false }).ToArray();
        double span = layers.Select(n => across ? n.Height : n.Width).DefaultIfEmpty().Max();
        foreach (var n in layers)
        {
            if (across)
                n.Height = span;
            else
                n.Width = span;
        }
        if (direction is "RL" or "BT")
            Array.Reverse(roots);
        var (w, h) = Pack(
            roots,
            columns > 0 ? columns
                : across ? Math.Max(1, roots.Length)
                : 1,
            gap ?? 64
        );
        foreach (var n in frames.Concat(list.Where(n => n.Frame == null)))
        {
            var origin = n.Parent?.Center ?? [w / 2, h / 2];
            n.Center = n.Position ?? [n.Center[0] + origin[0], n.Center[1] + origin[1]];
            if (n.Frame is { } f)
            {
                canvas.Scene.Groups.Add(
                    new(
                        n.Key,
                        n.Label,
                        f.Layer ? "layer" : "group",
                        Owners(n).Count() - 1,
                        f.Collapsed,
                        f.Hidden,
                        n.Center,
                        list.Where(m => m != n && Owners(m).Contains(n))
                            .Select(m => m.Key)
                            .ToArray()
                    )
                );
            }
        }
        foreach (var n in frames.AsEnumerable().Reverse())
        {
            var kids = Children(n);
            if (kids.Length == 0 || n.Frame!.Collapsed)
                continue;
            double l = kids.Min(m => m.Center[0] - m.Width / 2) - 24,
                r = kids.Max(m => m.Center[0] + m.Width / 2) + 24,
                t = kids.Min(m => m.Center[1] - m.Height / 2) - 50,
                b = kids.Max(m => m.Center[1] + m.Height / 2) + 24;
            n.Center = [(l + r) / 2, (t + b) / 2];
            n.Width = Math.Max(r - l, n.Frame.Layer && !across ? span : minimum[n]);
            n.Height = Math.Max(b - t, n.Frame.Layer && across ? span : 0);
        }
        foreach (var n in frames.Where(n => Visible(n) == n))
        {
            canvas.Frame(
                n.Key,
                n.Label,
                n.Center,
                n.Width,
                n.Height,
                n.Frame!.Layer,
                n.Frame.Collapsed,
                n.Style.Fill,
                n.Style.Stroke,
                n.Style.Text,
                Scope(n)
            );
        }
    }
}
