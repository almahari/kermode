global using System.Globalization;
global using System.Text;
global using System.Text.Json;
global using System.Text.RegularExpressions;
global using System.Xml.Linq;
global using static Kermode.Syntax;
using System.Diagnostics;
using System.Net;

namespace Kermode;

internal static class Program
{
    private const string Usage = """
        Kermode diagram editor and renderer
          kermode [serve] [--port PORT] [--open | --no-open] [--diagrams-dir PATH]
          kermode example [--syntax kermode|mermaid] [NAME]
          kermode themes
          kermode render [FILE|-] [-o FILE] [--theme bloom] [--scale 2]
                         [--scenario NAME] [--step N | --animated]
        Output: SVG (default), PNG, JPEG, HTML, PDF, GIF or MP4.
        Server settings in appsettings.json beside the executable (Kermode section):
          DiagramsDirectory (diagrams), Port (4317, 0 for a free port), OpenBrowser (true).
          Workspaces (array of paths) replaces KERMODE_WORKSPACES when non-empty.
        Environment overrides: KERMODE_DIAGRAMS_DIR, KERMODE_PORT, KERMODE_OPEN_BROWSER.
        Command-line options take precedence.
        """;

    public static async Task<int> Main(string[] args)
    {
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.InvariantCulture;
        Console.InputEncoding = Console.OutputEncoding = new UTF8Encoding(false);
        try
        {
            if (args.Any(x => x is "--help" or "-h"))
                Console.WriteLine(Usage);
            else if (args is ["--version" or "-V"])
                Console.WriteLine("kermode 0.1.0 (.NET 8)");
            else if (args.Length == 0 || args[0].StartsWith("--"))
                await Run("serve", args);
            else
                await Run(args[0], args[1..]);
            return 0;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"Error: {ex.Message}");
            return 1;
        }
    }

    private static async Task Run(string command, string[] args)
    {
        var options = new Dictionary<string, string>();
        string? file = null;
        var keys = command switch
        {
            "serve" => new[] { "--port", "--open", "--no-open", "--diagrams-dir" },
            "render" => ["--theme", "--scale", "--step", "--scenario", "--output", "--animated"],
            "example" => ["--syntax"],
            "themes" => [],
            _ => throw new ArgumentException(Usage),
        };
        for (int i = 0; i < args.Length; i++)
        {
            var arg = args[i];
            if (arg == "-" || !arg.StartsWith('-'))
            {
                if (file != null || command is not ("example" or "render"))
                    throw new ArgumentException(Usage);
                file = arg;
                continue;
            }
            var pair = arg.Split('=', 2);
            string key = pair[0] == "-o" ? "--output" : pair[0];
            if (!keys.Contains(key))
                throw new ArgumentException($"Unknown option {key}");
            if (key is "--open" or "--no-open" or "--animated")
            {
                if (pair.Length > 1)
                    throw new ArgumentException($"{key} does not take a value");
                options.Add(key, "");
            }
            else
                options.Add(
                    key,
                    pair.Length == 2 ? pair[1]
                        : ++i < args.Length ? args[i]
                        : throw new ArgumentException($"Expected a value for {key}")
                );
        }

        switch (command)
        {
            case "serve":
                await Serve(options);
                return;
            case "themes":
                Console.WriteLine(string.Join('\n', Renderer.Themes));
                return;
            case "example":
                var name = options.GetValueOrDefault("--syntax", "mermaid") switch
                {
                    "mermaid" => "examples.json",
                    "kermode" => "kermode.json",
                    _ => throw new ArgumentException("Choose mermaid or kermode"),
                };
                var catalog = JsonSerializer.Deserialize<Dictionary<string, string>>(
                    Assets.Text(name)
                )!;
                if (file == null)
                    Console.WriteLine(
                        string.Join('\n', catalog.Keys.Order(StringComparer.Ordinal))
                    );
                else
                    Console.WriteLine(
                        catalog
                            .FirstOrDefault(p =>
                                p.Key.Equals(file, StringComparison.OrdinalIgnoreCase)
                            )
                            .Value
                            ?? throw new ArgumentException(
                                "Unknown diagram. Run kermode example for a list."
                            )
                    );
                return;
        }

        var output = options.GetValueOrDefault("--output");
        var ext =
            output == null ? "svg" : Path.GetExtension(output).TrimStart('.').ToLowerInvariant();
        if (
            output != null
            && file is not (null or "-")
            && Path.GetFullPath(output)
                .Equals(Path.GetFullPath(file), StringComparison.OrdinalIgnoreCase)
        )
            throw new ArgumentException("Choose an output separate from your source");
        int? step = options.TryGetValue("--step", out var index) ? int.Parse(index) - 1 : null;
        if (step < 0)
            throw new ArgumentException("Step numbering starts at 1");
        if (options.ContainsKey("--animated"))
        {
            if (ext != "svg" || step != null)
                throw new ArgumentException("--animated needs SVG without --step");
            ext = "animated";
        }
        var source = file is null or "-" ? Console.In.ReadToEnd() : File.ReadAllText(file);
        var drawing = Renderer.Draw(source, options.GetValueOrDefault("--theme", "bloom"));
        int scenario = options.TryGetValue("--scenario", out var which)
            ? drawing.Tours.FindIndex(t => t.Name == which)
            : 0;
        if (scenario < 0)
            throw new ArgumentException("Unknown walkthrough");
        var bytes = Export.Create(
            drawing,
            ext,
            double.Parse(options.GetValueOrDefault("--scale", "2")),
            scenario,
            step
        );
        foreach (string warning in drawing.Warnings)
            Console.Error.WriteLine($"Warning: {warning}");
        if (output == null)
            Console.OpenStandardOutput().Write(bytes);
        else
        {
            // Replacing a file avoids overwriting the input through a link.
            string temporary = output + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                File.WriteAllBytes(temporary, bytes);
                File.Move(temporary, output, true);
            }
            finally
            {
                File.Delete(temporary);
            }
        }
    }

    private record RenderRequest(
        string Source,
        string? Theme,
        string? Format,
        int Scenario,
        int? Step
    );

    internal static (ushort Port, bool OpenBrowser, string DiagramsDirectory) ServerSettings(
        IConfiguration config,
        IReadOnlyDictionary<string, string> options
    )
    {
        var directory = options.GetValueOrDefault("--diagrams-dir")
            ?? config["KERMODE_DIAGRAMS_DIR"]
            ?? config["Kermode:DiagramsDirectory"]
            ?? "diagrams";
        if (string.IsNullOrWhiteSpace(directory))
            throw Error("Kermode DiagramsDirectory must be a non-empty path.");

        var portText = options.GetValueOrDefault("--port")
            ?? config["KERMODE_PORT"]
            ?? config["Kermode:Port"]
            ?? "4317";
        if (!ushort.TryParse(portText, out var port))
            throw Error("Kermode Port must be an integer from 0 to 65535.");

        bool open = options.ContainsKey("--open");
        bool noOpen = options.ContainsKey("--no-open");
        if (open && noOpen)
            throw Error("Choose either --open or --no-open.");
        if (!open && !noOpen)
        {
            var setting = config["KERMODE_OPEN_BROWSER"] ?? config["Kermode:OpenBrowser"] ?? "true";
            if (!bool.TryParse(setting, out open))
                throw Error("Kermode OpenBrowser must be true or false.");
        }
        return (port, open, directory);
    }

    internal static string[] WorkspaceDirectories(IConfiguration config)
    {
        var section = config.GetSection("Kermode:Workspaces");
        var paths = section.GetChildren().Select(item =>
            string.IsNullOrWhiteSpace(item.Value)
                ? throw Error("Each Kermode Workspaces entry must be a non-empty path.")
                : item.Value
        ).ToArray();
        if (paths.Length > 0)
            return paths;

        var list = string.IsNullOrWhiteSpace(section.Value)
            ? config["KERMODE_WORKSPACES"]
            : section.Value;
        return list?.Split(Path.PathSeparator, StringSplitOptions.RemoveEmptyEntries) ?? [];
    }

    private static async Task Serve(IReadOnlyDictionary<string, string> options)
    {
        var builder = WebApplication.CreateSlimBuilder(
            new WebApplicationOptions { ContentRootPath = AppContext.BaseDirectory }
        );
        var (port, open, diagramsDir) = ServerSettings(builder.Configuration, options);
        var library = new DiagramLibrary(diagramsDir, WorkspaceDirectories(builder.Configuration));
        builder.Logging.ClearProviders();
        builder.WebHost.ConfigureKestrel(o =>
        {
            o.Listen(IPAddress.Loopback, port);
            o.Limits.MaxRequestBodySize = 1 << 20;
        });
        await using var app = builder.Build();
        app.Use(
            async (ctx, next) =>
            {
                if (ctx.Request.Host.Value != $"127.0.0.1:{ctx.Connection.LocalPort}")
                {
                    ctx.Response.StatusCode = 400;
                    return;
                }
                ctx.Response.Headers.CacheControl = "no-store";
                ctx.Response.Headers.XContentTypeOptions = "nosniff";
                var images = ctx.Request.Path.Value is "/" or "/editor" or "/files" or "/markdown" or "/preview"
                    ? "https: http:"
                    : "";
                ctx.Response.Headers.ContentSecurityPolicy =
                    $"default-src 'self'; img-src {images} 'self' blob: data:; media-src data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'";
                try
                {
                    await next();
                }
                catch (Exception e) when (!ctx.Response.HasStarted)
                {
                    ctx.Response.StatusCode = e is BadHttpRequestException bad
                        ? bad.StatusCode
                        : 400;
                    ctx.Response.ContentType = "text/plain; charset=utf-8";
                    await ctx.Response.WriteAsync(e.Message);
                }
            }
        );
        void Asset(string route, string name, string mime) =>
            app.MapGet(route, () => Results.Stream(Assets.Open(name), mime));
        Asset("/", "index.html", "text/html; charset=utf-8");
        Asset("/editor", "index.html", "text/html; charset=utf-8");
        Asset("/markdown", "markdown.html", "text/html; charset=utf-8");
        Asset("/preview", "markdown.html", "text/html; charset=utf-8");
        Asset("/files", "index.html", "text/html; charset=utf-8");
        Asset("/help", "help.html", "text/html; charset=utf-8");
        Asset("/examples", "examples.json", "application/json");
        Asset("/examples/kermode", "kermode.json", "application/json");
        Asset("/favicon.ico", "kermode.ico", "image/x-icon");
        Asset("/bear.png", "kermode-bear.png", "image/png");
        Asset("/guides.png", "guides.png", "image/png");
        foreach (
            string name in new[]
            {
                "app",
                "help",
                "reference",
                "player",
                "author",
                "arrows",
                "studio",
                "files",
                "workspace",
                "projects",
                "reader",
                "markdown",
                "gfm.min",
                "placement",
                "importers",
                "js-yaml.min",
            }
        )
        {
            Asset($"/{name}.js", name + ".js", "text/javascript; charset=utf-8");
            if (name is "app" or "help" or "player" or "studio" or "projects" or "files" or "reader" or "markdown" or "gfm.min")
                Asset($"/{name}.css", name + ".css", "text/css");
        }
        app.MapPost(
            "/files",
            async (HttpRequest request) =>
            {
                if (
                    !request.HasJsonContentType()
                    || (
                        request.Headers.TryGetValue("Origin", out var origin)
                        && origin.ToString() != $"http://{request.Host}"
                    )
                )
                    return Results.BadRequest();
                var cmd =
                    await request.ReadFromJsonAsync<DiagramLibrary.Command>()
                    ?? throw Error("Missing file request");
                return Results.Json(library.Handle(cmd));
            }
        );
        using var slots = new SemaphoreSlim(4);
        app.MapPost(
            "/render",
            async (HttpRequest request) =>
            {
                if (!request.HasJsonContentType())
                    return Results.BadRequest();
                var r =
                    await request.ReadFromJsonAsync<RenderRequest>()
                    ?? throw new InvalidDataException("Missing request");
                var ct = request.HttpContext.RequestAborted;
                await slots.WaitAsync(ct);
                try
                {
                    var drawing = Renderer.Draw(r.Source ?? "", r.Theme ?? "bloom");
                    if (string.IsNullOrEmpty(r.Format))
                        return Results.Json(drawing);
                    var bytes = Export.Create(drawing, r.Format, 2, r.Scenario, r.Step, ct);
                    return Results.Bytes(bytes, Export.Mime(r.Format));
                }
                finally
                {
                    slots.Release();
                }
            }
        );
        await app.StartAsync();
        var url = app.Urls.Single();
        Console.WriteLine($"Kermode running at {url}  •  Press Ctrl+C to stop");
        Console.WriteLine($"Diagram folder: {library.Root}");
        if (open)
        {
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch (Exception e)
            {
                Console.Error.WriteLine($"Open {url} in your browser. {e.Message}");
            }
        }
        await app.WaitForShutdownAsync();
    }
}
