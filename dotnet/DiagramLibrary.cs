using System.Security.Cryptography;

namespace Kermode;

// The same relative-path protocol as src/server_files.rs. Files are never
// mounted as web content. The editor receives source inside JSON only.
internal sealed class DiagramLibrary(string directory, IEnumerable<string> workspaces)
{
    public string Root { get; } = Path.GetFullPath(directory);
    private readonly object gate = new();
    private const int Limit = 1 << 20;
    private const string Conflict =
        "This file changed on disk. Reopen it in Files or save a copy.";
    private static readonly UTF8Encoding Utf8 = new(false, true);

    internal record Command(string Action, string Path, string? Source, string? Version,
        string? Destination = null, string? Workspace = null);

    private readonly Dictionary<string, string> projects =
        workspaces.Select(Path.GetFullPath).Distinct()
            .ToDictionary(path => Revision(path, "")[..16], path => path);

    private static string Folder(string root, IEnumerable<string> parts)
    {
        foreach (var part in parts)
        {
            if (!Valid(part)) throw Error("Invalid folder name");
            root = Path.Combine(root, part);
            CheckDirectory(root);
        }
        return root;
    }

    private static bool Valid(string s) =>
        s.Length > 0
        && !s.StartsWith('.')
        && !s.EndsWith('.')
        && !s.EndsWith(' ')
        && !s.Any(c => char.IsControl(c) || "\\/:*?\"<>|".Contains(c))
        && !Regex.IsMatch(
            s.Split('.')[0].TrimEnd().ToUpperInvariant(),
            @"^(NUL|CON|PRN|AUX|CONIN\$|CONOUT\$|(?:LPT|COM)[0-9¹²³])$"
        );

    private static bool Document(string name) =>
        Path.GetExtension(name).ToLowerInvariant() is ".kmd" or ".kermode" or ".mmd" or ".mermaid" or ".md" or ".markdown";

    private static void CheckDirectory(string path)
    {
        var attrs = File.GetAttributes(path);
        if (
            (attrs & (FileAttributes.ReparsePoint | FileAttributes.Directory))
            != FileAttributes.Directory
        )
            throw Error("Choose a real folder inside the diagram directory");
    }

    private static string Revision(string path, string text) =>
        Convert.ToHexString(SHA256.HashData(Utf8.GetBytes(path + "\0" + text)));

    private static byte[] ReadBytes(string path, int limit)
    {
        if (
            (
                File.GetAttributes(path)
                & (FileAttributes.ReparsePoint | FileAttributes.Directory | FileAttributes.Device)
            ) != 0
        )
            throw Error("Choose a regular file");
        using var input = File.OpenRead(path);
        if (input.Length > limit)
            throw Error($"File exceeds {limit / Limit} MiB");
        byte[] bytes = new byte[input.Length];
        input.ReadExactly(bytes);
        return bytes;
    }

    private static string Read(string path) => Utf8.GetString(ReadBytes(path, Limit));

    private static string CheckVersion(string path, string expected)
    {
        if (!File.Exists(path))
            throw Error(Conflict);
        var previous = Read(path);
        if (Revision(path, previous) != expected)
            throw Error(Conflict);
        return previous;
    }

    private static object Save(string path, string source, string? version)
    {
        if (version != null)
        {
            var old = CheckVersion(path, version);
            if (File.GetAttributes(path).HasFlag(FileAttributes.ReadOnly))
                throw Error("This file is read-only");
            if (old.StartsWith('\ufeff') && !source.StartsWith('\ufeff'))
                source = "\ufeff" + source;
            if (old.Contains("\r\n"))
                source = source.Replace("\r\n", "\n").Replace("\n", "\r\n");
        }
        else if (File.Exists(path) || Directory.Exists(path))
            throw Error("That name already exists. Choose another name.");
        var data = Utf8.GetBytes(source);
        if (data.Length > Limit)
            throw Error("File exceeds 1 MiB");
        var temp = Path.Combine(Path.GetDirectoryName(path)!, $".kermode-{Guid.NewGuid():N}.tmp");
        var stream = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        try
        {
            using (stream)
            {
                if (version != null && !OperatingSystem.IsWindows())
                    File.SetUnixFileMode(temp, File.GetUnixFileMode(path));
                stream.Write(data);
                stream.Flush(true);
            }
            if (version != null)
                CheckVersion(path, version);
            File.Move(temp, path, overwrite: version != null);
        }
        finally
        {
            File.Delete(temp);
        }
        return new { version = Revision(path, source) };
    }

    public object Handle(Command cmd)
    {
        lock (gate)
        {
            if (cmd.Path == null || cmd.Action == null)
                throw Error("Expected a file action and path");
            string[] parts = cmd.Path.Length == 0 ? [] : cmd.Path.Split('/');
            if (parts.Any(p => !Valid(p)))
                throw Error("Invalid file or folder name");
            if (cmd.Action == "workspaces")
            {
                var roots = new Dictionary<string, string>(projects) { ["main"] = Root };
                return new { roots = roots.Select(pair => new {
                    id = pair.Key, name = new DirectoryInfo(pair.Value).Name
                }) };
            }
            var scope = (cmd.Workspace ?? "main").Split('/');
            var root = scope[0] == "main" ? Root
                : projects.GetValueOrDefault(scope[0]) ?? throw Error("Unknown workspace");
            if (root == Root && !Directory.Exists(root)) Directory.CreateDirectory(root);
            CheckDirectory(root);
            root = Folder(root, scope.Skip(1));
            int parents = parts.Length - (cmd.Action == "list" ? 0 : 1);
            if (parents < 0) throw Error("Enter a name");
            var dir = Folder(root, parts.Take(parents));
            if (cmd.Action == "list")
            {
                var entries = new DirectoryInfo(dir)
                    .EnumerateFileSystemInfos()
                    .Where(f =>
                        Valid(f.Name)
                        && (f.Attributes & (FileAttributes.ReparsePoint | FileAttributes.Device))
                            == 0
                        && (f is DirectoryInfo || Document(f.Name))
                    )
                    .Select(f => new { name = f.Name, folder = f is DirectoryInfo })
                    .ToArray();
                return new { entries, root = new DirectoryInfo(root).Name };
            }
            var name = parts[^1];
            var path = Path.Combine(dir, name);
            if (cmd.Action == "mkdir")
            {
                if (Directory.Exists(path) || File.Exists(path))
                    throw Error("That name already exists. Choose another name.");
                Directory.CreateDirectory(path);
                return new { };
            }
            if (cmd.Action == "image")
            {
                string mime = Path.GetExtension(name).ToLowerInvariant() switch
                {
                    ".jpg" or ".jpeg" => "image/jpeg",
                    ".png" => "image/png",
                    ".webp" => "image/webp",
                    ".gif" => "image/gif",
                    ".svg" => "image/svg+xml",
                    ".avif" => "image/avif",
                    _ => throw Error("Unsupported image format"),
                };
                return new { mime, data = ReadBytes(path, 10 * Limit) };
            }
            if (!Document(name))
                throw Error("Use .md, .markdown, .kmd, .kermode, .mmd or .mermaid");
            if (cmd.Action is "move" or "duplicate" or "delete")
            {
                var original = CheckVersion(path, cmd.Version ?? throw Error(Conflict));
                if (cmd.Action == "delete")
                {
                    File.Delete(path);
                    return new { };
                }
                var target = (cmd.Destination ?? "").Split('/');
                if (!Valid(target[^1]) || !Document(target[^1]))
                    throw Error("Choose a valid Markdown or diagram filename");
                var dest = Path.Combine(Folder(root, target.SkipLast(1)), target[^1]);
                if (cmd.Action == "duplicate") return Save(dest, original, null);
                File.Move(path, dest, overwrite: false);
                return new { version = Revision(dest, original) };
            }
            if (cmd.Action == "save")
                return Save(path, cmd.Source ?? throw Error("Missing source"), cmd.Version);
            if (cmd.Action != "open")
                throw Error("Unknown file action");
            string text = Read(path);
            return new
            {
                version = Revision(path, text),
                source = text.StartsWith('\ufeff') ? text[1..] : text,
            };
        }
    }
}
