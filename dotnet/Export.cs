using System.Buffers.Binary;
using System.Diagnostics;

namespace Kermode;

internal static class Export
{
    public static string Mime(string format) =>
        format switch
        {
            "svg" or "animated" => "image/svg+xml",
            "html" => "text/html; charset=utf-8",
            "png" => "image/png",
            "jpg" or "jpeg" => "image/jpeg",
            "pdf" => "application/pdf",
            "gif" => "image/gif",
            "mp4" => "video/mp4",
            _ => throw Error("Choose SVG, PNG, JPEG, HTML, GIF, MP4 or PDF"),
        };

    public static byte[] Create(
        Drawing d,
        string format,
        double scale,
        int scenario,
        int? step,
        CancellationToken ct = default
    )
    {
        Mime(format);
        if (format is "svg" or "png" or "jpg" or "jpeg")
        {
            var svg = step is int i ? new Board(d, Selected()).Snapshot(i) : d.Svg;
            if (format == "svg")
                return Encoding.UTF8.GetBytes(svg);
            if (!(scale >= .1 && scale <= 8))
                throw Error("Scale must be between 0.1 and 8");
            return Naiad.Raster(svg, format, scale)[8..];
        }
        Tour Selected() =>
            scenario >= 0 && scenario < d.Tours.Count
                ? d.Tours[scenario]
                : throw Error(
                    "Choose an existing walkthrough or use SVG, PNG or JPG for a static diagram"
                );
        if (step != null)
            throw Error("Use PNG, JPEG or SVG for a step snapshot");
        var tour = Selected();
        if (format == "html")
        {
            // Keep the default JSON encoder: escaping '<' keeps user text inside the inert data script.
            var data = JsonSerializer.Serialize(
                d,
                new JsonSerializerOptions(JsonSerializerDefaults.Web)
            );
            return Encoding.UTF8.GetBytes(
                $$"""
                <!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; media-src data:; style-src 'unsafe-inline'"><title>Kermode walkthrough</title><style>{{Assets.Text(
                    "player.css"
                )}}body{margin:0}.player{height:100dvh}</style><script type="application/json" id="data">{{data}}</script><main class="player"></main><script>{{Assets.Text(
                    "player.js"
                )}}
                createPlayer(document.querySelector('main'),JSON.parse(document.getElementById('data').textContent),{{scenario}});</script></html>
                """
            );
        }
        var board = new Board(d, tour);
        return format switch
        {
            "animated" => Encoding.UTF8.GetBytes(board.Svg()),
            "pdf" => Pdf(board, ct),
            "gif" or "mp4" => Movie(board, format, ct),
            _ => throw Error("Invalid format"),
        };
    }

    // Each page is a JPEG snapshot, with an image XObject and a drawing stream.
    private static byte[] Pdf(Board board, CancellationToken ct)
    {
        using var stream = new MemoryStream();
        var offsets = new List<long>();
        int pages = board.Tour.Steps.Count;
        void Write(string s) => stream.Write(Encoding.ASCII.GetBytes(s));
        void Object(string body, ReadOnlySpan<byte> data = default)
        {
            offsets.Add(stream.Position);
            Write($"{offsets.Count} 0 obj\n<< {body}");
            if (data.IsEmpty)
                Write(" >>");
            else
            {
                Write($" /Length {data.Length} >>\nstream\n");
                stream.Write(data);
                Write("\nendstream");
            }
            Write("\nendobj\n");
        }
        Write("%PDF-1.7\n");
        Object("/Type /Catalog /Pages 2 0 R");
        var kids = Enumerable.Range(0, pages).Select(i => $"{3 + i * 3} 0 R");
        Object($"/Type /Pages /Count {pages} /Kids [{string.Join(" ", kids)}]");
        for (int i = 0; i < pages; i++)
        {
            ct.ThrowIfCancellationRequested();
            var image = Naiad.Raster(board.Snapshot(i), "jpg", 1.5);
            int w = BinaryPrimitives.ReadInt32LittleEndian(image),
                h = BinaryPrimitives.ReadInt32LittleEndian(image.AsSpan(4));
            int id = 3 + i * 3;
            Object(
                $"/Type /Page /Parent 2 0 R /MediaBox [0 0 {w / 2d} {h / 2d}] /Resources << /XObject << /Step {id + 1} 0 R >> >> /Contents {id + 2} 0 R"
            );
            Object(
                $"/Type /XObject /Subtype /Image /Width {w} /Height {h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode",
                image.AsSpan(8)
            );
            Object("", Encoding.ASCII.GetBytes($"q {w / 2d} 0 0 {h / 2d} 0 0 cm /Step Do Q"));
        }
        long xref = stream.Position;
        Write($"xref\n0 {offsets.Count + 1}\n0000000000 65535 f \n");
        foreach (long offset in offsets)
            Write($"{offset:D10} 00000 n \n");
        Write($"trailer\n<< /Root 1 0 R /Size {offsets.Count + 1} >>\nstartxref\n{xref}\n%%EOF\n");
        return stream.ToArray();
    }

    private static byte[] Movie(Board board, string format, CancellationToken ct)
    {
        if (board.Tour.Duration > 180000)
            throw Error(
                "Video exports support up to three minutes. Use HTML for longer walkthroughs."
            );
        using var stream = new MemoryStream();
        void Frames(Stream dest)
        {
            for (long t = 0; t < board.Tour.Duration; t += 100)
            {
                ct.ThrowIfCancellationRequested();
                var frame = Naiad.Raster(
                    board.Svg(t),
                    format == "gif" ? "gif" : "png",
                    board.MovieScale
                );
                if (t == 0 && format == "gif")
                {
                    dest.Write("GIF89a"u8);
                    dest.Write(frame.AsSpan(0, 2));
                    dest.Write(frame.AsSpan(4, 2));
                    // Logical screen, no global palette. Each frame has a local palette.
                    dest.Write([0x70, 0, 0, 0x21, 0xff, 11]);
                    dest.Write("NETSCAPE2.0"u8);
                    dest.Write([3, 1, 0, 0, 0]);
                }
                dest.Write(frame.AsSpan(8));
            }
        }
        if (format == "gif")
        {
            Frames(stream);
            stream.WriteByte(0x3b);
        }
        else
        {
            var local = Path.Combine(
                AppContext.BaseDirectory,
                OperatingSystem.IsWindows() ? "kermode-ffmpeg.exe" : "kermode-ffmpeg"
            );
            var binary =
                Environment.GetEnvironmentVariable("KERMODE_FFMPEG")
                ?? (File.Exists(local) ? local : "ffmpeg");
            using var ffmpeg = new Process
            {
                StartInfo = new ProcessStartInfo(binary)
                {
                    UseShellExecute = false,
                    RedirectStandardInput = true,
                    RedirectStandardOutput = true,
                    CreateNoWindow = true,
                    Arguments =
                        "-loglevel error -f image2pipe -framerate 10 -i pipe:0 -vf pad=ceil(iw/2)*2:ceil(ih/2)*2 -c:v libx264 -pix_fmt yuv420p -movflags frag_keyframe+empty_moov -f mp4 pipe:1",
                },
            };
            try
            {
                ffmpeg.Start();
            }
            catch (System.ComponentModel.Win32Exception)
            {
                throw Error(
                    "MP4 requires FFmpeg with libx264. Set KERMODE_FFMPEG or install ffmpeg on PATH."
                );
            }
            var copy = ffmpeg.StandardOutput.BaseStream.CopyToAsync(stream, ct);
            using var cancel = ct.Register(() =>
            {
                if (!ffmpeg.HasExited)
                    ffmpeg.Kill();
            });
            try
            {
                Frames(ffmpeg.StandardInput.BaseStream);
            }
            finally
            {
                ffmpeg.StandardInput.Close();
                ffmpeg.WaitForExit();
                copy.GetAwaiter().GetResult();
            }
            if (ffmpeg.ExitCode != 0)
                throw Error("FFmpeg failed to encode MP4");
        }
        return stream.ToArray();
    }
}
