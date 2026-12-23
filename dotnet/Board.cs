namespace Kermode;

// An absent time emits SVG animation. A supplied time freezes the same timeline.
internal sealed class Board
{
    private readonly Drawing drawing;
    public Tour Tour { get; }
    private readonly double x,
        y,
        w,
        h;
    private readonly string bg,
        content;
    private readonly (string Svg, int Height)[] captions;
    private readonly int footer;
    public double MovieScale => Math.Min(1, 880 / Math.Max(w, h + footer + 24));

    public Board(Drawing d, Tour tour)
    {
        drawing = d;
        Tour = tour;
        bg = d.Background ?? "#ffffff";
        var root = XElement.Parse(d.Svg);
        var box = ((string?)root.Attribute("viewBox") ?? "")
            .Split(' ', StringSplitOptions.RemoveEmptyEntries)
            .Select(double.Parse)
            .ToArray();
        if (box.Length != 4)
            throw Error("Missing diagram dimensions");
        w = Math.Max(540, box[2]);
        h = box[3];
        x = box[0] - (w - box[2]) / 2;
        y = box[1];
        var attributes = new StringBuilder();
        foreach (var key in new[] { "font-size", "font-weight", "text-anchor", "fill" })
            if (root.Attribute(key) is XAttribute value)
                attributes.Append($" {key}=\"{Escape(value.Value)}\"");
        content =
            $"<g{attributes}>{d.Svg[(d.Svg.IndexOf('>') + 1)..d.Svg.LastIndexOf("</svg>", StringComparison.Ordinal)]}</g>";
        captions = Tour.Steps.Select(Caption).ToArray();
        footer = captions.Max(c => c.Height);
    }

    private static IEnumerable<string> Wrap(string text, int limit, bool code)
    {
        var line = new StringBuilder();
        int columns = 0;
        foreach (
            string word in code
                ? [text]
                : text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)
        )
        {
            if (columns > 0)
            {
                if (columns + 1 + word.EnumerateRunes().Count() > limit)
                {
                    yield return line.ToString();
                    line.Clear();
                    columns = 0;
                }
                else
                {
                    line.Append(' ');
                    columns++;
                }
            }
            foreach (var c in word.EnumerateRunes())
            {
                if (columns == limit)
                {
                    yield return line.ToString();
                    line.Clear();
                    columns = 0;
                }
                line.Append(c);
                columns++;
            }
        }
        if (code || columns > 0)
            yield return line.ToString();
    }

    private static IEnumerable<(string Text, bool Header)> SnippetRows(Step step, int columns)
    {
        foreach (var block in step.Snippets)
        {
            if (block.Language == "narration")
                continue;
            yield return (
                block.Language.ToLowerInvariant() switch
                {
                    "log" or "logs" => "Logs",
                    "" => "Code",
                    _ => block.Language,
                },
                true
            );
            foreach (var text in block.Text.Split('\n'))
            foreach (var line in Wrap(text.Replace("\t", "    "), columns, true))
                yield return (line, false);
        }
    }

    private (string, int) Caption(Step step, int index)
    {
        var parts = new List<string>
        {
            $"{index + 1} / {Tour.Steps.Count}   ·   {step.Title}",
            step.Description,
        };
        foreach (var e in Tour.Events.Where(e => e.Start >= step.Start && e.Start < step.End))
        {
            var detail = string.Join(" · ", new[] { e.Branch, e.Description }.Where(s => s != ""));
            if (detail != "" && !parts.Contains(detail))
                parts.Add(detail);
        }
        var b = new StringBuilder();
        int dy = 26;
        for (int j = 0; j < parts.Count; j++)
        {
            int size = j == 0 ? 16 : 14;
            foreach (var line in Wrap(parts[j], ((int)w - 42) / size, false))
            {
                b.Append(
                    $"<text x=\"18\" y=\"{dy}\" font-size=\"{size}\" font-weight=\"{(j == 0 ? 700 : 400)}\" fill=\"{(j == 0 ? "#5631c7" : "#33334e")}\">{Escape(line)}</text>"
                );
                dy += 20;
            }
        }
        const int maxRows = 18;
        var rows = SnippetRows(step, ((int)w - 64) / 12).Take(maxRows + 1).ToList();
        if (rows.Count == 0)
            return (b.ToString(), dy);
        if (rows.Count > maxRows)
        {
            rows.RemoveRange(maxRows - 1, 2);
            if (rows[^1].Header)
                rows.RemoveAt(rows.Count - 1);
            rows.Add(("… Full text in the HTML export", true));
        }
        b.Append(
            $"<rect x=\"18\" y=\"{dy - 5}\" width=\"{(int)w - 36}\" height=\"{rows.Count * 17 + 16}\" rx=\"8\" fill=\"#202038\"/>"
        );
        dy += 16;
        foreach (var (text, header) in rows)
        {
            b.Append(
                $"<text x=\"32\" y=\"{dy}\" font-family=\"monospace\" font-size=\"12\" xml:space=\"preserve\" fill=\"{(header ? "#b5f3e2" : "#edf0ff")}\">{Escape(text)}</text>"
            );
            dy += 17;
        }
        return (b.ToString(), dy + 9);
    }

    private string Camera(Cue e)
    {
        var n = drawing.Scene.Nodes[e.From];
        double factor = Math.Max(.58, Math.Max((n[2] + 32) / w, (n[3] + 32) / h));
        return $"translate({x + w / 2},{y + h / 2}) scale({1 / factor}) translate({-n[0]},{-n[1]})";
    }

    private void Marks(StringBuilder b, Cue e, long end, long? time)
    {
        double p = (time.GetValueOrDefault() - e.Start) / (double)(end - e.Start);
        foreach (var id in new[] { e.From, e.To })
        {
            if (id.Length == 0)
                continue;
            var n = drawing.Scene.Nodes[id];
            double pad =
                e.Action == "pulse" && time != null ? 6 + 4 * Math.Sin(p * 4 * Math.PI) : 5;
            b.Append(
                $"<rect x=\"{n[0] - n[2] / 2 - pad}\" y=\"{n[1] - n[3] / 2 - pad}\" width=\"{n[2] + 2 * pad}\" height=\"{n[3] + 2 * pad}\""
            );
            if (e.Action == "hide")
            {
                b.Append($" fill=\"{bg}\"/>");
                continue;
            }
            b.Append($" rx=\"12\" stroke=\"{e.Color}\" stroke-width=\"3\" fill=\"none\">");
            if (e.Action == "pulse" && time == null)
                b.Append(
                    "<animate attributeName=\"stroke-width\" values=\"2;7;2\" dur=\"1s\" repeatCount=\"indefinite\"/>"
                );
            b.Append("</rect>");
        }
        if (e.Edge is not int edge)
            return;
        string path = drawing.Scene.Edges[edge][2];
        b.Append(
            $"<path d=\"{Escape(path)}\" stroke=\"{e.Color}\" stroke-width=\"3\" fill=\"none\"/><circle fill=\"{e.Color}\" r=\"7\" stroke=\"white\" stroke-width=\"2\""
        );
        if (time != null)
        {
            var point = Naiad.Query(
                new
                {
                    op = "sample",
                    path,
                    fraction = e.Reverse ? 1 - p : p,
                }
            );
            b.Append($" cx=\"{point[0]}\" cy=\"{point[1]}\"/>");
        }
        else
            b.Append(
                $"><animateMotion begin=\"{e.Start}ms\" dur=\"{end - e.Start}ms\" path=\"{Escape(path)}\" keyPoints=\"{(e.Reverse ? "1;0" : "0;1")}\" keyTimes=\"0;1\" calcMode=\"linear\"/></circle>"
            );
    }

    private static string Timed(long start, long end, bool freeze = false)
    {
        string duration = freeze ? "fill=\"freeze\"" : $"dur=\"{end - start}ms\"";
        return $"<g visibility=\"hidden\"><set attributeName=\"visibility\" to=\"visible\" begin=\"{start}ms\" {duration}/>";
    }

    public string Snapshot(int index)
    {
        if (index < 0 || index >= captions.Length)
            throw Error("Step number is out of range");
        var step = Tour.Steps[index];
        return Svg((step.Start + step.End) / 2, index);
    }

    public string Svg(long? time = null, int? forced = null)
    {
        int foot = forced is int idx ? captions[idx].Height : footer;
        var b = new StringBuilder();
        b.Append(
            $"<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h + foot + 24}\" viewBox=\"0 0 {w} {h + foot + 24}\" font-family=\"Arial,sans-serif\"><rect width=\"{w}\" height=\"{h + foot + 24}\" fill=\"{bg}\"/><g transform=\"translate({-x},{12 - y})\"><g"
        );
        var zooms = Tour.Events.Where(e => e.Action == "zoom");
        if (time != null && zooms.FirstOrDefault(e => time >= e.Start && time < e.End) is Cue zoom)
            b.Append($" transform=\"{Camera(zoom)}\"");
        b.Append('>');
        if (time == null)
            foreach (var e in zooms)
                b.Append(
                    $"<set attributeName=\"transform\" begin=\"{e.Start}ms\" dur=\"{e.End - e.Start}ms\" to=\"{Camera(e)}\"/>"
                );
        b.Append(content);
        var groups = drawing.Scene.Groups;
        var hides = new List<(string Id, long Start, long End)>();
        for (int i = 0; i < Tour.Events.Count; i++)
        {
            var e = Tour.Events[i];
            long end =
                e.Action == "hide"
                    ? Tour.Events.Skip(i + 1)
                        .FirstOrDefault(next =>
                            next.From == e.From && next.Action is "hide" or "show"
                        )
                        ?.Start ?? Tour.Duration
                    : e.End;
            if (end <= e.Start || time < e.Start || time >= end)
                continue;
            if (e.Action == "hide" && groups.Any(g => g.Id == e.From))
            {
                hides.Add((e.From, e.Start, end));
                continue;
            }
            int depth = 0;
            foreach (var g in groups)
            {
                if (
                    g.Id != e.From
                    && g.Id != e.To
                    && !g.Members.Contains(e.From)
                    && !g.Members.Contains(e.To)
                )
                    continue;
                b.Append($"<g data-owner=\"{g.Id}\">");
                depth++;
            }
            if (time == null)
                b.Append(Timed(e.Start, end));
            Marks(b, e, end, time);
            if (time == null)
                b.Append("</g>");
            while (depth-- > 0)
                b.Append("</g>");
        }
        foreach (var (id, start, end) in hides)
        {
            string tag = $"<g data-owner=\"{id}\">";
            b.Replace(
                tag,
                time != null
                    ? "<g opacity=\"0\">"
                    : $"{tag}<set attributeName=\"opacity\" to=\"0\" begin=\"{start}ms\" dur=\"{end - start}ms\"/>"
            );
        }
        b.Append(
            $"</g></g><g transform=\"translate(0,{h + 24})\"><rect width=\"{w}\" height=\"{foot}\" fill=\"#f4f2ff\"/>"
        );
        for (int i = 0; i < captions.Length; i++)
        {
            var s = Tour.Steps[i];
            if (forced != null ? forced != i : time < s.Start || time >= s.End)
                continue;
            if (time == null)
                b.Append(Timed(s.Start, s.End, i == captions.Length - 1));
            b.Append(captions[i].Svg);
            if (time == null)
                b.Append("</g>");
        }
        return b.Append("</g></svg>").ToString();
    }
}
