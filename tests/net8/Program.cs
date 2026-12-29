using System.Diagnostics;
using System.Globalization;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using Kermode;
using Microsoft.Extensions.Configuration;

CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;

// Exercise the published executable itself, including the embedded assets,
// the first concurrent renders and the native Wasmtime library.
if (args is ["--smoke", var folder])
{
    Check(File.Exists(Path.Combine(folder, "appsettings.json")), "Missing external appsettings.json");
    var exe = Path.GetFullPath(
        Path.Combine(folder, OperatingSystem.IsWindows() ? "kermode.exe" : "kermode")
    );
    var library = Directory.CreateTempSubdirectory("kermode-files-");
    using var process = Process.Start(
        new ProcessStartInfo(exe)
        {
            ArgumentList =
            {
                "serve",
                "--port",
                "0",
                "--no-open",
                "--diagrams-dir",
                library.FullName,
            },
            RedirectStandardOutput = true,
            UseShellExecute = false,
        }
    )!;
    try
    {
        var line = await process.StandardOutput.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(30));
        var url =
            line?.Split(' ').SingleOrDefault(s => s.StartsWith("http://127.0.0.1:"))
            ?? throw new Exception($"Server failed to start: {line}");
        using var http = new HttpClient(new HttpClientHandler { UseProxy = false })
        {
            BaseAddress = new Uri(url),
        };
        foreach (string route in new[] { "/", "/files", "/help" })
        {
            string page = await http.GetStringAsync(route);
            Check(page.Contains("href=\"/favicon.ico\""), $"Missing favicon on {route}");
            if (route == "/files")
            {
                foreach (var id in new[] { "fileEntries", "previewTabs", "editPreview" })
                    Check(page.Contains($"id=\"{id}\""), $"Files page missing {id}");
                foreach (var asset in new[] { "workspace.js", "projects.js", "projects.css", "reader.js", "reader.css" })
                    Check((await http.GetStringAsync("/" + asset)).Length > 0, $"Missing {asset}");
            }
            if (route == "/")
                Check(page.Contains("Kermode"), "Editor unavailable");
        }
        using var favicon = await http.GetAsync("/favicon.ico");
        favicon.EnsureSuccessStatusCode();
        Check(favicon.Content.Headers.ContentType?.MediaType == "image/x-icon", "Favicon type");
        byte[] icon = await favicon.Content.ReadAsByteArrayAsync();
        Check(icon is [0, 0, 1, 0, ..] && icon.Length > 22, "Missing ICO data");
        var requests = Enumerable
            .Range(0, 16)
            .Select(async i =>
            {
                string source = i % 2 == 0 ? "flowchart LR\nA --> B" : "kermode\nA -> B";
                using var response = await http.PostAsJsonAsync(
                    "/render",
                    new { source, format = "png" }
                );
                response.EnsureSuccessStatusCode();
                byte[] image = await response.Content.ReadAsByteArrayAsync();
                Check(image is [137, 80, 78, 71, ..], "Missing PNG");
            })
            .ToArray();
        await Task.WhenAll(requests);
        async Task<JsonElement> Files(object request)
        {
            using var response = await http.PostAsJsonAsync("/files", request);
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<JsonElement>();
        }
        await Files(new { action = "mkdir", path = "Orders" });
        const string diagram = "Orders/Flow.kmd";
        await Files(
            new
            {
                action = "save",
                path = diagram,
                source = "kermode\nA -> B",
            }
        );
        var listing = await Files(new { action = "list", path = "Orders" });
        Check(
            listing.GetProperty("entries")[0].GetProperty("name").GetString() == "Flow.kmd",
            "Server folder listing"
        );
        var opened = await Files(new { action = "open", path = diagram });
        var edit = new
        {
            action = "save",
            path = diagram,
            source = "kermode\nA -> Updated",
            version = opened.GetProperty("version").GetString(),
        };
        await Files(edit);
        Check(
            File.ReadAllText(Path.Combine(library.FullName, diagram)) == edit.source,
            "Nested source update"
        );
        using var stale = await http.PostAsJsonAsync("/files", edit);
        Check(!stale.IsSuccessStatusCode, "Reject stale saves");
        Console.WriteLine(
            "Packaged editor, nested file saves and concurrent PNG rendering passed."
        );
    }
    finally
    {
        if (!process.HasExited)
            process.Kill(entireProcessTree: true);
        await process.WaitForExitAsync();
        library.Delete(recursive: true);
    }
    return;
}

void Check(bool ok, string message)
{
    if (!ok)
        throw new Exception(message);
}
void Reject(Action action, string expected)
{
    try
    {
        action();
    }
    catch (InvalidDataException e)
        when (e.Message.Contains(expected, StringComparison.OrdinalIgnoreCase))
    {
        return;
    }
    throw new Exception($"Expected error containing {expected}");
}

using (var config = new ConfigurationManager())
{
    var options = new Dictionary<string, string>();
    (ushort, bool, string) Settings() => Kermode.Program.ServerSettings(config, options);
    Check(Settings() == (4317, true, "diagrams"), "Built-in server defaults");
    string[] Workspaces() => Kermode.Program.WorkspaceDirectories(config);
    Check(Workspaces().Length == 0, "No extra workspaces by default");
    config["KERMODE_WORKSPACES"] = $"Docs{Path.PathSeparator}Flows";
    Check(Workspaces().SequenceEqual(["Docs", "Flows"]), "Workspace environment fallback");
    config["Kermode:Workspaces"] = "Project notes";
    Check(Workspaces().SequenceEqual(["Project notes"]), "Workspace path overrides environment");
    config["Kermode:Workspaces"] = null;
    config["Kermode:Workspaces:0"] = "Service docs";
    config["Kermode:Workspaces:1"] = "Architecture";
    Check(Workspaces().SequenceEqual(["Service docs", "Architecture"]), "Workspace list replaces environment");
    config["Kermode:Workspaces:1"] = " ";
    Reject(() => Workspaces(), "Workspaces");
    config["Kermode:DiagramsDirectory"] = "Docs";
    config["Kermode:Port"] = "5000";
    config["Kermode:OpenBrowser"] = "false";
    Check(Settings() == (5000, false, "Docs"), "Kermode configuration");
    config["KERMODE_DIAGRAMS_DIR"] = "Team docs";
    config["KERMODE_PORT"] = "0";
    config["KERMODE_OPEN_BROWSER"] = "true";
    Check(Settings() == (0, true, "Team docs"), "Environment overrides");
    config["KERMODE_PORT"] = "65536";
    Reject(() => Settings(), "Port");
    options["--port"] = "6000";
    config["KERMODE_OPEN_BROWSER"] = "invalid";
    Reject(() => Settings(), "OpenBrowser");
    options["--no-open"] = "";
    options["--diagrams-dir"] = " ";
    Reject(() => Settings(), "DiagramsDirectory");
    options["--diagrams-dir"] = "Custom";
    Check(Settings() == (6000, false, "Custom"), "Command-line overrides");
    options["--open"] = "";
    Reject(() => Settings(), "either");
    options.Remove("--no-open");
    Check(Settings() == (6000, true, "Custom"), "Explicit browser launch");
}

var linked = Renderer.Draw("kermode\nA -> B\nclick A \"../Docs/First steps.md#setup\"", "bloom");
Check(linked.Scene.FileLinks["A"] == "../Docs/First steps.md#setup", "Project file link");
Check(!linked.Svg.Contains("First steps"), "Project paths stay out of SVG");
Reject(() => Renderer.Draw("kermode\nA -> B\nclick C \"Guide.md\"", "bloom"), "Unknown node");
var customClick = Renderer.Draw("kermode\ncomponent click box\nclick A \"Old label\"", "bloom");
Check(customClick.Scene.FileLinks.Count == 0, "Custom click component");

var catalogs = new[] { "examples.json", "kermode.json" }
    .Select(n => JsonSerializer.Deserialize<Dictionary<string, string>>(Assets.Text(n))!)
    .ToList();
int total = 0;
foreach (var catalog in catalogs)
{
    foreach (var (name, source) in catalog)
    {
        var d = Renderer.Draw(source, "bloom");
        Check(XElement.Parse(d.Svg).Name.LocalName == "svg", name);
        Check(
            Export.Create(d, "png", .5, 0, null).AsSpan(1, 3).SequenceEqual("PNG"u8),
            name + " PNG"
        );
        Check(Export.Create(d, "jpeg", .5, 0, null) is [255, 216, 255, ..], name + " JPEG");
        total++;
    }
    foreach (string theme in Renderer.Themes)
    {
        var d = Renderer.Draw(catalog["Login walkthrough"], theme);
        Check(d.Scene.Edges.Count == 4 && d.Scene.Nodes.Count == 5, theme + " login scene");
        Check(
            d.Tours is [{ Duration: 12000 }, { Name: "Invalid password", Duration: 10000 }],
            theme + " schedules"
        );
        Check(d.Tours[0].Steps[3].Start == 7000, theme + " parallel");
        foreach (var step in d.Tours.SelectMany(t => t.Steps))
            Check(
                step.Snippets is [{ Language: "sql" or "javascript" }, { Language: "log" }],
                step.Title
            );
    }
}
Check(total == 55, "catalog coverage");
Console.WriteLine(
    $"Rendered {total} templates to SVG, PNG and JPEG and checked login in all {Renderer.Themes.Length} themes."
);

foreach (
    var source in new[]
    {
        "kermode\nA -> B \"via\"\nbox C\nplace A 0 0\nplace B 500 0\nplace C 250 0",
        "flowchart LR\nA -->|via| B\nC[block]\n%% @place A 0 0\n%% @place B 500 0\n%% @place C 250 0",
    }
)
{
    var drawing = Renderer.Draw(source, "bloom");
    string path = drawing.Scene.Edges.Single()[2];
    Check(
        path.Count(c => c == 'L') == 3 && drawing.Svg.Contains(path) && drawing.Svg.Contains("via"),
        "route around pinned node"
    );
    var clear = Renderer.Draw(source.Replace("250 0", "250 200"), "bloom");
    Check(clear.Scene.Edges.Single()[2].Count(c => c == 'L') < 2, "clear route");
}

string grouped = catalogs[1]["Groups and layers"];
var bands = Renderer.Draw(grouped, "bloom").Scene;
Check(bands.Groups.Count == 4 && bands.Groups[2].Depth == 1, "nested group");
Check(
    bands.Nodes["web"][2] == bands.Nodes["storage"][2]
        && bands.Nodes["storage"][1] > bands.Nodes["services"][1],
    "horizontal layers"
);
var columns = Renderer.Draw(grouped.Replace("layout down", "layout right"), "dark").Scene;
Check(
    columns.Nodes["web"][3] == columns.Nodes["storage"][3]
        && columns.Nodes["storage"][0] > columns.Nodes["services"][0],
    "vertical layers"
);
string fold = grouped + "\ncollapse services\n";
const string groupTour =
    "walkthrough \"Access\" {\nstep 1 {\nflow ui -> auth\nflow auth -> token\n}\n}";
var folded = Renderer.Draw(fold + groupTour, "bloom");
Check(
    !folded.Scene.Nodes.ContainsKey("auth")
        && folded.Scene.Edges[0][1] == "auth"
        && folded.Scene.Edges[0][2].Length > 0
        && folded.Scene.Edges[1][2] == "",
    "folded arrows"
);
Check(
    folded.Tours[0].Events[0].To == "services" && folded.Tours[0].Events[1].Action == "pulse",
    "folded actions"
);
var hidden = Renderer.Draw(fold + "hide identity\n" + groupTour, "bloom");
Check(
    hidden.Scene.Edges.All(e => e[2] == "")
        && hidden.Tours[0].Events.Count == 0
        && hidden.Tours[0].Duration == folded.Tours[0].Duration,
    "hidden subtree"
);
foreach (
    string body in new[]
    {
        "group g {",
        "}",
        "group g {\nlayer x {\n}\n}",
        "box g\ncollapse g",
        "box g\ngroup g {\n}",
    }
)
    Reject(() => Renderer.Draw("kermode\n" + body, "bloom"), "Line ");
var symbols = Renderer.Draw(
    """
    kermode
    component page document
    page A "Order"
    hexagon B
    subroutine C
    A-.->B "==>"==>C<->D head open // <--> stays in the comment
    place A 0 0
    place B 0 180
    place C 220 340
    place D 420 300
    walkthrough "Demo" {
      step 1 { flow D -> C }
    }
    """,
    "bloom"
);
Check(
    symbols.Scene.Nodes["A"][3] == 64
        && symbols.Scene.Nodes["B"][3] == 60
        && symbols.Scene.Nodes["C"][3] == 54,
    "native shape bounds"
);
Check(symbols.Scene.Edges[0][2].StartsWith("M0 26"), "document port");
Check(
    symbols.Arrows
        is [
            { Style.Pattern: "dotted", Label: "==>" },
            { Style.Width: 4 },
            { Style.Both: true, Style.Head: "open" },
        ],
    "chained arrows"
);
Check(
    symbols.Svg.Contains("marker-start=")
        && symbols.Svg.Contains("auto-start-reverse")
        && symbols.Tours[0].Events[0].Reverse,
    "two-way playback"
);
var legacy = Renderer.Draw("kermode\ncomponent document circle\ndocument A\nA<-->B", "dark");
Check(
    legacy.Svg.Contains("<circle") && legacy.Svg.Contains("marker-start"),
    "existing component names and two-way alias"
);
foreach (var invalid in new[] { "A -.->", "A ==>", "A <->" })
    Reject(() => Renderer.Draw("kermode\n" + invalid, "bloom"), "Line 2");

const string mixed = """
    kermode flow
    A -> B "Request" curve smooth color #2178ae width 3 => C head diamond
    A -> D curve straight head none
    A -> E curve step pattern dotted head circle
    links #7755ee
    curve rounded
    radius 20
    place A 0 0
    place B 300 -120
    place C 620 0
    place D 300 0
    place E 300 120
    walkthrough "Login" {
        step "Send" { flow A -> B }
        step "Read" { flow B -> C }
    }
    """;
var arrows = Renderer.Draw(mixed, "bloom");
var paths = arrows.Scene.Edges.Select(e => e[2]).ToArray();
Check(paths[0].Contains('C') && paths[1].Contains('Q'), "mixed curves");
Check(paths[2] == "M71 0L229 0" && paths[3].Count(c => c == 'L') == 3, "straight and step");
Check(
    arrows.Arrows[1].Style is { Radius: 20, Pattern: "dashed", Color: "#7755ee" },
    "inherited defaults"
);
var svgRoot = XElement.Parse(arrows.Svg);
var links = svgRoot.Elements(svgRoot.Name.Namespace + "path").ToArray();
Check(links.Select(e => (string?)e.Attribute("d")).SequenceEqual(paths), "scene geometry");
Check(
    (string?)links[0].Attribute("stroke-width") == "3"
        && (string?)links[0].Attribute("stroke") == "#2178ae",
    "line style"
);
Check(
    links[2].Attribute("marker-end") == null
        && (string?)links[3].Attribute("stroke-linecap") == "round",
    "heads and dots"
);
var motion = Encoding.UTF8.GetString(Export.Create(arrows, "animated", 1, 0, null));
foreach (var path in paths.Take(2))
    Check(motion.Contains($"path=\"{path}\""), "walkthrough motion path");
Check(Export.Create(arrows, "png", 1, 0, 1).Length > 100, "rounded snapshot");
foreach (string pin in new[] { "", "\nplace A 0 0" })
{
    var loop = Renderer.Draw("kermode\nA -> A curve smooth" + pin, "bloom");
    Check(loop.Scene.Edges.Single()[2].Contains('Q'), "smooth self-loop");
}
var mermaidArrows = Renderer.Draw(
    "flowchart LR\nA --> B\nA --> C\nlinkStyle 0 interpolate basis stroke:#2178ae\nlinkStyle 1 interpolate step stroke:#7755ee",
    "bloom"
);
Check(
    mermaidArrows.Scene.Edges[0][2].Contains('C') && mermaidArrows.Svg.Contains("#7755ee"),
    "Mermaid linkStyle"
);

const string native = """
    // A reusable component with literal punctuation
    kermode
    component service pill stroke #ef1234
    service api "A & B // <tag>"
    service queue "Queue"
    api->queue "sends \"jobs\"" => db
    database db "Data"
    style queue fill #abcdef
    place api -25 40
    """;
foreach (var theme in Renderer.Themes)
{
    var d = Renderer.Draw(native, theme);
    Check(
        d.Scene.Nodes["api"][0] == -25
            && d.Svg.Contains("#abcdef")
            && d.Svg.Contains("stroke-dasharray"),
        "style/placement"
    );
    Check(XElement.Parse(d.Svg).Value.Contains("A & B // <tag>"), "escaping");
    var m = Renderer.Draw("flowchart TD\nA --> B\n%% @place A 99 44", theme);
    Check(m.Placeable && m.Scene.Nodes["A"] is [99, 44, ..], theme + " Mermaid manual placement");
}
foreach (var layout in new[] { "down", "up", "left", "right", "grid 2" })
{
    var p = Renderer.Draw($"kermode\nlayout {layout}\nA->B->C", "bloom").Scene.Nodes;
    var a = p["A"];
    var b = p["B"];
    Check(
        layout switch
        {
            "up" => a[1] > b[1],
            "down" => a[1] < b[1],
            "left" => a[0] > b[0],
            "right" => a[0] < b[0],
            _ => a[1] == b[1] && p["C"][1] > a[1],
        },
        layout
    );
}
foreach (
    var invalid in new[]
    {
        "a ->",
        "a -> b curve wavy",
        "a -> b curve -> c",
        "a -> b color red",
        "a -> b width NaN",
        "a -> b radius -1",
        "a -> b head square",
        "a -> b pattern unknown",
        "a -> b unsupported x",
        "layout grid 0",
        "place a NaN 4",
        "diamond a \"unfinished",
        "style a fill red",
        "box <bad>",
        "component a circle fill #12",
        "place typo 7 10",
        "box a \"again\"",
    }
)
    Reject(() => Renderer.Draw("kermode\nbox a\n" + invalid, "bloom"), "Line 3");
Reject(() => Renderer.Draw("kermode pie\n\"A\" -1", "bloom"), "positive");
Reject(() => Renderer.Draw("kermode\nA -> B", "unknown"), "theme");

Drawing Script(string steps) =>
    Renderer.Draw("kermode\nA -> B -> C\nwalkthrough \"Run\" {\n" + steps + "\n}", "bloom");
foreach (var (join, expected) in new[] { ("all", 3000), ("any", 500), ("none", 0), ("2", 2000) })
{
    var tour = Script(
        $$"""
        step 1 {
          parallel wait {{join}} {
            branch "Lookup" {
              flow A -> B duration 1s
              flow B -> A duration 2s
            }
            pulse C duration 500ms
            highlight B
          }
        }
        step "Next" { flow B -> C duration 1s }
        """
    )
        .Tours.Single();
    Check(
        tour.Steps[1].Start == expected && tour.Duration == Math.Max(expected + 1000, 3000),
        join
    );
    Check(
        tour.Events.Count == 5 && tour.Events.Any(e => e.Reverse && e.End == 3000),
        "reverse flow"
    );
    var branches = tour.Steps[0].Branches;
    Check(
        branches.Count == 3
            && branches[0].Name == "Lookup"
            && tour.Steps[1].Branches.Count == 0
            && tour.Events.Count(e => e.BranchId == branches[0].Id) == 2,
        "Branches stay with their source step for wait " + join
    );
}
var repeat = Script(
    """
    step "Retry" {
      duration 500ms
      background {
        delay 1s
        pulse C duration 5s
      }
      repeat 2 {
        parallel {
          flow A -> B
          flow B -> C delay 250ms
        }
      }
      wait
      zoom C
    }
    """
)
    .Tours.Single();
Check(
    repeat.Pauses is [1500] && repeat.Events.Count == 6 && repeat.Duration == 6000,
    "repeat and background"
);
foreach (
    string bad in new[]
    {
        "pulse D",
        "flow A -> C",
        "delay -4s",
        "repeat 101 { pulse A }",
        "flow A -> B color red",
        "parallel wait 2 { pulse B }",
        "```scene\n{bad}\n```\npulse B",
        "```scene\n{\"choices\":{\"Next\":\"Unknown\"}}\n```\npulse B",
        "```scene\n{\"queue\":{\"Q\":123}}\n```\npulse B",
        "```narration\nhttps://example.org/file.wav\n```\npulse B",
        "```log\nunclosed",
    }
)
    Reject(() => Script("step 1 {\n" + bad + "\n}"), "Line 5");
var demo = Script(
    """
    step "Test" {
        ````html
        </script><script>alert(2)</script>
          ```

        %% literal
        ````
        flow A -> B duration 100ms
        zoom B duration 100ms
    }
    """
);
Check(
    demo.Tours.Single().Steps[0].Snippets[0].Text.EndsWith("  ```\n\n%% literal"),
    "literal snippet"
);
var html = Encoding.UTF8.GetString(Export.Create(demo, "html", 1, 0, null));
Check(!html.Contains("</script><script>alert") && html.Contains("createPlayer("), "passive HTML");
var animated = XElement.Parse(Encoding.UTF8.GetString(Export.Create(demo, "animated", 1, 0, null)));
Check(animated.Descendants().Any(e => e.Name.LocalName == "animateMotion"), "animated path");
Check(Export.Create(demo, "gif", 1, 0, null).AsSpan().StartsWith("GIF89a"u8), "GIF");
Check(Export.Create(demo, "pdf", 1, 0, null).AsSpan().StartsWith("%PDF"u8), "PDF");
Check(Export.Create(demo, "png", 1, 0, 0)[0] == 137, "snapshot");
Reject(() => Export.Create(demo, "png", 1, 0, 1), "range");
var longLog = Script("step 1 {\n```log\n" + new string('界', 2000) + "END\n```\npulse B\n}");
Check(
    Encoding
        .UTF8.GetString(Export.Create(longLog, "svg", 1, 0, 0))
        .Contains("Full text in the HTML export"),
    "bounded log"
);
Console.WriteLine("Layouts, syntax, walkthrough scheduling, validation and exports passed.");
