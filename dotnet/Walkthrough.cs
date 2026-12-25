namespace Kermode;

internal record Snippet(int First, int Last, string Language, string Text);

internal record Branch(int Id, int Parent, string Name, string Description, string Color);

internal record Step(
    int First,
    int Last,
    long Start,
    long End,
    string Title,
    string Description,
    List<Snippet> Snippets,
    List<Branch> Branches
);

internal record Cue(
    string Action,
    string From,
    string To,
    long Start,
    long End,
    string Color,
    string Description,
    string Branch,
    int BranchId,
    int? Edge,
    bool Reverse
);

internal record Tour(
    string Name,
    int First,
    int Last,
    List<Step> Steps,
    List<Cue> Events,
    long Duration,
    long[] Pauses
);

internal sealed class Walkthrough(Scene scene)
{
    private sealed class Block(int line, string[] words)
    {
        public int First = line,
            Last = line;
        public string[] Head = words;
        public List<Block> Body = [];
        public List<Snippet> Snippets = [];
        public bool Property => Head[0] is "duration" or "title" or "description" or "color";
        public IEnumerable<Block> Actions => Body.Where(b => !b.Property);
    }

    private static List<Block> Parse(string[] lines, int index)
    {
        bool comments = lines[index].TrimStart().StartsWith("%%");
        string Literal(string s)
        {
            if (!comments || !s.TrimStart().StartsWith("%%"))
                return s;
            var body = s.TrimStart()[2..];
            return body.StartsWith(' ') ? body[1..] : body;
        }
        var stack = new Stack<Block>();
        stack.Push(new Block(0, ["root"]));
        for (int i = index; i < lines.Length; i++)
        {
            int n = i + 1;
            var literal = Literal(lines[i]);
            string opening = literal.TrimStart();
            if (opening.StartsWith("```"))
            {
                if (stack.Peek().Head[0] != "step")
                    throw Error($"Line {n}: put code or logs directly inside a step");
                var indent = literal[..(literal.Length - opening.Length)];
                var rest = opening.TrimStart('`');
                var fence = opening[..(opening.Length - rest.Length)];
                var language = rest.Trim();
                if (!Regex.IsMatch(language, @"^[A-Za-z0-9_+#.\-]{0,32}$"))
                    throw Error($"Line {n}: use a short language name");
                List<string> body = [];
                while (++i < lines.Length)
                {
                    string raw = Literal(lines[i]);
                    if (raw.Trim() == fence)
                        break;
                    if (raw.Any(c => c < ' ' && c != '\t' || c is '\ufffe' or '\uffff'))
                        throw Error($"Line {i + 1}: remove control characters from snippet");
                    body.Add(
                        raw.StartsWith(indent, StringComparison.Ordinal)
                            ? raw[indent.Length..]
                            : raw
                    );
                }
                if (i == lines.Length)
                    throw Error($"Line {n}: missing closing {fence} for snippet");
                string text = string.Join('\n', body);
                if (string.IsNullOrWhiteSpace(text))
                    throw Error($"Line {n}: add code or logs between the fences");
                stack.Peek().Snippets.Add(new(n, i + 1, language, text));
                continue;
            }
            List<string> head = [];
            foreach (string word in At(n, () => Tokens(Clean(lines[i]))).Append(""))
            {
                if (word is not ("{" or "}" or ""))
                {
                    head.Add(word);
                    continue;
                }
                if (head.Count != 0)
                {
                    var block = new Block(n, head.ToArray());
                    head.Clear();
                    stack.Peek().Body.Add(block);
                    if (word == "{")
                    {
                        if (stack.Count > 24)
                            throw Error($"Line {n}: too many nested blocks");
                        stack.Push(block);
                    }
                }
                else if (word == "{")
                    throw Error($"Line {n}: unexpected opening brace");
                if (word == "}")
                {
                    if (stack.Count == 1)
                        throw Error($"Line {n}: unexpected closing brace");
                    stack.Pop().Last = n;
                }
            }
        }
        if (stack.Count != 1)
            throw Error($"Line {stack.Peek().First}: missing closing brace");
        return stack.Peek().Body;
    }

    private static long Time(string s)
    {
        var ms = s.EndsWith("ms");
        if (!ms && !s.EndsWith('s'))
            throw Error("Use a duration like 2s or 500ms");
        double v = Number(s[..^(ms ? 2 : 1)], 0, 3600000) * (ms ? 1 : 1000);
        if (v < 1 || v > 3600000)
            throw Error("Duration must be 1ms to 1h");
        return (long)Math.Round(v, MidpointRounding.AwayFromZero);
    }

    private record Settings(
        long Duration = 2000,
        string Color = "",
        string Title = "",
        string Description = "",
        string Branch = "",
        int BranchId = 0
    )
    {
        public Settings Set(string key, string value) =>
            key switch
            {
                "duration" => this with { Duration = Time(value) },
                "color" => this with { Color = Syntax.Color(value) },
                "title" => this with { Title = Label(value) },
                "description" => this with { Description = Label(value) },
                _ => throw Error($"Unknown setting '{key}'"),
            };

        public Settings Read(Block b) =>
            b
                .Body.Where(p => p.Property)
                .Aggregate(
                    this,
                    (s, p) =>
                        At(
                            p.First,
                            () =>
                                p.Head.Length == 2
                                    ? s.Set(p.Head[0], p.Head[1])
                                    : throw Error("Expected one value")
                        )
                );
    }

    private readonly List<Cue> events = [];
    private List<Branch> branches = [];
    private readonly SortedSet<long> pauses = [];
    private int actions;

    private long Sequence(Block b, long t, Settings settings)
    {
        if (!b.Actions.Any())
            throw Error($"Line {b.First}: add an action inside the block");
        foreach (var child in b.Actions)
            t = At(child.First, () => Action(child, t, settings));
        return t;
    }

    private long Action(Block b, long t, Settings parent, bool parallelChild = false)
    {
        if (++actions > 2048)
            throw Error("Walkthrough exceeds 2048 expanded actions");
        var s = parent.Read(b);
        string[] h = b.Head;
        // Keep branches tied to their originating step, even across early joins.
        bool named = h is ["branch", _];
        if (parallelChild || named)
        {
            var name = named ? Label(h[1]) : s.Title;
            s = s with { BranchId = actions, Branch = named ? name : s.Branch };
            branches.Add(new(s.BranchId, parent.BranchId, name, s.Description, s.Color));
        }
        switch (h)
        {
            case ["parallel"] or ["parallel", "wait", _]:
                string[] colors = ["#7044ed", "#008f7a", "#df6b19", "#ce3671", "#3173db"];
                List<long> finishes = [];
                foreach (var child in b.Actions)
                {
                    var branch = s;
                    if (s.Color == "" && !child.Body.Any(p => p.Head[0] == "color"))
                        branch = s with { Color = colors[finishes.Count % colors.Length] };
                    finishes.Add(At(child.First, () => Action(child, t, branch, true)));
                }
                if (finishes.Count == 0)
                    throw Error("Add a parallel action");
                finishes.Sort();
                // A join advances only the cursor. Outstanding events continue.
                return (h.Length == 1 ? "all" : h[2]) switch
                {
                    "none" => t,
                    "all" => finishes[^1],
                    "any" => finishes[0],
                    var wanted => finishes[Count(wanted, finishes.Count) - 1],
                };
            case ["branch", _]:
                return Sequence(b, t, s);
            case ["background"]:
                Sequence(b, t, s);
                return t;
            case ["repeat" or "loop", var times]:
                int count = Count(times, 100);
                for (int i = 0; i < count; i++)
                    t = Sequence(b, t, s);
                return t;
            case ["delay" or "wait", var duration]:
                return t + Time(duration);
            case ["wait"]:
                pauses.Add(t);
                return t;
        }
        if (b.Actions.Any())
            throw Error("Only settings belong inside an action");
        bool flow = h is ["flow", _, "->", _, ..];
        if (!flow && h is not ["highlight" or "pulse" or "hide" or "show" or "zoom", _, ..])
            throw Error($"Unknown or incomplete action '{string.Join(" ", h)}'");
        string a = h[1],
            z = flow ? h[3] : "";
        for (int i = flow ? 4 : 2; i < h.Length; i += 2)
        {
            if (i + 1 >= h.Length)
                throw Error("Missing action setting value");
            if (h[i] == "delay")
                t += Time(h[i + 1]);
            else
                s = s.Set(h[i], h[i + 1]);
        }
        var from = scene.Target(a);
        var to = scene.Target(z);
        int? edge = null;
        bool reverse = false;
        if (flow)
        {
            edge = scene.Edges.FindIndex(e => e[0] == a && e[1] == z);
            if (edge < 0)
            {
                edge = scene.Edges.FindIndex(e => e[0] == z && e[1] == a);
                reverse = true;
            }
            if (edge < 0)
                throw Error($"No connection between {a} and {z}");
        }
        long end = t + s.Duration;
        if (from == null || to == null)
            return end;
        bool internalFlow = edge is int idx && scene.Edges[idx][2].Length == 0;
        if (internalFlow)
            edge = null;
        events.Add(
            new(
                internalFlow ? "pulse" : h[0],
                from,
                internalFlow ? "" : to,
                t,
                end,
                s.Color == "" ? "#7445ee" : s.Color,
                s.Description,
                s.Branch,
                s.BranchId,
                edge,
                reverse
            )
        );
        return end;
    }

    private Tour Build(Block block, string name)
    {
        var steps = new List<Step>();
        long t = 0;
        foreach (var step in block.Body)
        {
            var h = step.Head;
            if (h is not (["step"] or ["step", _]))
                throw Error($"Line {step.First}: expected a step block");
            var title = "";
            if (h.Length == 2 && !uint.TryParse(h[1], out _))
                title = At(step.First, () => Label(h[1]));
            var s = new Settings(Title: title).Read(step);
            long start = t;
            branches = [];
            t = Sequence(step, t, s with { Title = "", Description = "" });
            steps.Add(
                new(
                    step.First,
                    step.Last,
                    start,
                    t,
                    s.Title == "" ? $"Step {steps.Count + 1}" : s.Title,
                    s.Description,
                    step.Snippets,
                    branches
                )
            );
        }
        if (steps.Count == 0)
            throw Error($"Line {block.First}: add at least one step");
        long duration = Math.Max(t, events.Select(e => e.End).DefaultIfEmpty().Max());
        if (duration is < 1 or > 86400000)
            throw Error("Walkthrough duration must be between 1ms and 24h");
        steps[^1] = steps[^1] with { End = duration };
        return new(
            name,
            block.First,
            block.Last,
            steps,
            events.OrderBy(e => e.Start).ToList(),
            duration,
            pauses.ToArray()
        );
    }

    public static void Compile(string[] lines, int index, Drawing drawing)
    {
        foreach (var block in Parse(lines, index))
        {
            if (block.Head is not ["walkthrough", var title])
                throw Error($"Line {block.First}: expected walkthrough \"Name\"");
            var name = At(block.First, () => Label(title));
            if (drawing.Tours.Any(t => t.Name == name))
                throw Error($"Duplicate walkthrough '{name}'");
            drawing.Tours.Add(new Walkthrough(drawing.Scene).Build(block, name));
        }
        var names = drawing.Tours.Select(t => t.Name).ToHashSet();
        foreach (var step in drawing.Tours.SelectMany(t => t.Steps))
        {
            var seen = new HashSet<string>();
            foreach (var block in step.Snippets.Where(s => s.Language is "scene" or "narration"))
            {
                if (!seen.Add(block.Language))
                    throw Error($"Line {block.First}: only one {block.Language} block per step");
                if (block.Language == "narration")
                {
                    if (
                        !Regex.IsMatch(
                            block.Text,
                            @"^data:audio/(mpeg|mp4|ogg|webm|wav);base64,[A-Za-z0-9+/]+={0,2}$"
                        )
                    )
                        throw Error($"Line {block.First}: attach a local audio file");
                    continue;
                }
                At(block.First, () => ValidateScene(block.Text, names));
            }
        }
    }

    private static bool ValidateScene(string text, HashSet<string> names)
    {
        JsonElement state;
        try
        {
            state = JsonSerializer.Deserialize<JsonElement>(text);
        }
        catch (JsonException)
        {
            throw Error("Expected a JSON object inside scene");
        }
        if (state.ValueKind != JsonValueKind.Object)
            throw Error("Expected a JSON object inside scene");
        foreach (var field in state.EnumerateObject())
        {
            var item = field.Value;
            bool obj = item.ValueKind == JsonValueKind.Object;
            bool valid = field.Name switch
            {
                "variables" => obj,
                "queue" => obj
                    && item.EnumerateObject().All(p => p.Value.ValueKind == JsonValueKind.Array),
                "database" => obj
                    && item.EnumerateObject().All(p => p.Value.ValueKind == JsonValueKind.Object),
                "breakpoint" => item.ValueKind is JsonValueKind.True or JsonValueKind.False,
                "lines" => item.ValueKind == JsonValueKind.Array
                    && item.EnumerateArray()
                        .All(v =>
                            v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n) && n > 0
                        ),
                "choices" => obj
                    && item.EnumerateObject()
                        .All(p =>
                            p.Value.ValueKind == JsonValueKind.String
                            && names.Contains(p.Value.GetString()!)
                        ),
                "status" or "traceId" => item.ValueKind == JsonValueKind.String,
                "request" or "response" or "payload" => true,
                _ => false,
            };
            if (!valid)
                throw Error(
                    $"Invalid scene field '{field.Name}'"
                        + (field.Name == "choices" ? ". Use existing walkthrough names" : "")
                );
        }
        return true;
    }
}
