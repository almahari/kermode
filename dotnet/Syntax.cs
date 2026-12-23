namespace Kermode;

internal static class Syntax
{
    public static string Escape(string s) => System.Security.SecurityElement.Escape(s)!;

    public static InvalidDataException Error(string message) => new(message);

    public static T At<T>(int number, Func<T> action)
    {
        try
        {
            return action();
        }
        catch (InvalidDataException e) when (!e.Message.StartsWith("Line "))
        {
            throw Error($"Line {number}: {e.Message}");
        }
    }

    // Retain quotes until a label is expected to distinguish text from commands.
    public static string[] Tokens(string line, List<int>? ends = null)
    {
        List<string> words = [];
        int Symbol(int i) =>
            line.AsSpan(i) switch
            {
                ['-', '.', '-', '>', ..] or ['<', '-', '-', '>', ..] => 4,
                ['<', '-', '>', ..] or ['=', '=', '>', ..] => 3,
                ['-' or '=', '>', ..] or ['/', '/', ..] => 2,
                _ => 0,
            };
        int i = 0;
        while (i < line.Length)
        {
            if (char.IsWhiteSpace(line[i]))
            {
                i++;
                continue;
            }
            int start = i;
            int symbol = Symbol(i);
            if (symbol > 0)
            {
                if (line[i] == '/')
                    break;
                i += symbol;
            }
            else if (line[i] == '"')
            {
                i++;
                while (i < line.Length && line[i] != '"')
                    i += line[i] == '\\' ? 2 : 1;
                if (i >= line.Length)
                    throw Error("Unclosed quoted label");
                i++;
            }
            else
                while (
                    i < line.Length
                    && !char.IsWhiteSpace(line[i])
                    && line[i] != '"'
                    && Symbol(i) == 0
                )
                    i++;
            words.Add(line[start..i]);
            ends?.Add(i);
        }
        return words.ToArray();
    }

    public static string Label(string s)
    {
        string? text;
        try
        {
            text = JsonSerializer.Deserialize<string>(s);
        }
        catch (JsonException)
        {
            throw Error($"Expected a double-quoted label, found {s}");
        }
        if (
            string.IsNullOrWhiteSpace(text)
            || text.Any(c => char.IsControl(c) || c is '\ufffe' or '\uffff')
        )
            throw Error("Use a nonempty, single-line label");
        return text;
    }

    public static string Id(string s) =>
        Regex.IsMatch(s, @"^[A-Za-z_][A-Za-z0-9_-]*$") ? s : throw Error($"Invalid ID '{s}'");

    public static string Color(string s) =>
        Regex.IsMatch(s, @"^#[a-fA-F0-9]{6}$") ? s : throw Error($"Expected #RRGGBB, found '{s}'");

    public static double Number(string s, double min, double max) =>
        double.TryParse(s, NumberStyles.Float, CultureInfo.InvariantCulture, out double d)
        && d >= min
        && d <= max
            ? d
            : throw Error($"Expected number between {min} and {max}, found '{s}'");

    public static double Coord(string s) => Number(s, -100000, 100000);

    public static int Count(string s, int max) =>
        int.TryParse(s, out int i) && i >= 1 && i <= max ? i : throw Error($"Expected 1–{max}");

    public static string Clean(string line)
    {
        var s = line.Trim();
        return s.StartsWith("%%") ? s[2..].Trim() : s;
    }
}

internal static class Charts
{
    public static string Convert(string kind, IEnumerable<(int Line, string[] Words)> rows)
    {
        string Caption(string token)
        {
            var text = Label(token);
            return text.Contains('"') || text.Contains(';') || text.Contains("%%")
                ? throw Error("Avoid double quotes, semicolons and %% inside chart labels")
                : text;
        }
        var lines = new List<string>
        {
            kind switch
            {
                "sequence" => "sequenceDiagram",
                "bar" or "line" => "xychart",
                _ => kind,
            },
        };
        List<string> names = [];
        List<double> values = [];
        int count = 0;
        foreach (var (number, words) in rows)
        {
            At(
                number,
                () =>
                {
                    switch (words)
                    {
                        case ["actor", var key, var name] when kind == "sequence":
                            lines.Add($"participant {Id(key)} as {Caption(name)}");
                            break;
                        case [var a, "->" or "=>", var b, var label] when kind == "sequence":
                            lines.Add(
                                $"{Id(a)}{(words[1] == "->" ? "->>" : "-->>")}{Id(b)}: {Caption(label)}"
                            );
                            count++;
                            break;
                        case var _ when kind == "sequence":
                            throw Error("Use actor ID \"Name\" or A -> B \"Message\"");
                        case ["title", var title] when lines.Count == 1:
                            var caption = Caption(title);
                            lines.Add(
                                kind is "bar" or "line"
                                    ? $"title \"{caption}\""
                                    : $"title {caption}"
                            );
                            break;
                        case [var whenToken, var eventToken] when kind == "timeline":
                            var whenText = Caption(whenToken);
                            var eventText = Caption(eventToken);
                            if (whenText.Contains(':') || eventText.Contains(':'))
                                throw Error("Avoid colons in timeline entries");
                            lines.Add($"{whenText} : {eventText}");
                            count++;
                            break;
                        case [var category, var value]:
                            var nameText = Caption(category);
                            var n = Number(value, -1e15, 1e15);
                            if (kind == "pie")
                            {
                                if (n <= 0)
                                    throw Error("Slice values must be positive");
                                lines.Add($"\"{nameText}\" : {n}");
                            }
                            else
                            {
                                names.Add($"\"{nameText}\"");
                                values.Add(n);
                            }
                            count++;
                            break;
                        default:
                            throw Error("Expected a quoted category and value");
                    }
                    return true;
                }
            );
        }
        if (count == 0)
            throw Error($"Add data to your {kind} diagram");
        if (names.Count > 0)
        {
            lines.Add($"x-axis [{string.Join(", ", names)}]");
            if (kind == "bar")
            {
                var min = Math.Min(0, values.Min());
                var max = Math.Max(0, values.Max());
                lines.Add($"y-axis {min} --> {(min == max ? 1 : max)}");
            }
            lines.Add($"{kind} [{string.Join(", ", values)}]");
        }
        return string.Join('\n', lines);
    }
}
