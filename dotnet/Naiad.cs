using System.IO.Compression;
using System.Text.Json;
using Wasmtime;

namespace Kermode;

// No WASI or host imports. Share compiled code, isolate each call's memory.
internal sealed class Naiad
{
    private static readonly Lazy<Naiad> Library = new(() => new());
    private readonly Engine engine;
    private readonly Module module;

    private Naiad()
    {
        var config = new Config().WithCacheConfig(null!).WithFuelConsumption(true);
        engine = new Engine(config);
        using var input = new GZipStream(Assets.Open("naiad.wasm.gz"), CompressionMode.Decompress);
        using var output = new MemoryStream();
        input.CopyTo(output);
        module = Module.FromBytes(engine, "naiad", output.ToArray());
    }

    public static JsonElement Query(object request) =>
        JsonSerializer.Deserialize<JsonElement>(Library.Value.Call(request));

    public static byte[] Raster(string svg, string format, double scale) =>
        Library.Value.Call(
            new
            {
                op = "raster",
                svg,
                format,
                scale,
                delay = 10,
            }
        );

    private byte[] Call(object request)
    {
        using var store = new Store(engine);
        store.SetLimits(memorySize: 640L << 20);
        store.Fuel = 30_000_000_000;
        using var linker = new Linker(engine);
        var instance = linker.Instantiate(store, module);
        var memory = instance.GetMemory("memory")!;
        var alloc = instance.GetFunction<int, int>("alloc")!;
        var invoke = instance.GetFunction<int, int, long>("invoke")!;
        var bytes = JsonSerializer.SerializeToUtf8Bytes(request);
        var ptr = alloc(bytes.Length);
        bytes.CopyTo(memory.GetSpan(ptr, bytes.Length));
        long result = invoke(ptr, bytes.Length);
        var data = memory.GetSpan((uint)result, (int)(result >> 32) & int.MaxValue);
        if (result < 0)
            throw new InvalidDataException(System.Text.Encoding.UTF8.GetString(data));
        return data.ToArray();
    }
}

internal static class Assets
{
    public static Stream Open(string name) =>
        typeof(Assets).Assembly.GetManifestResourceStream(name)
        ?? throw new FileNotFoundException($"Missing embedded asset {name}");

    public static string Text(string name)
    {
        using var reader = new StreamReader(Open(name));
        return reader.ReadToEnd();
    }
}
