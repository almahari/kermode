# Offline rendering dependencies

The .NET 8 project and its tests use `packages/` as the local NuGet feed. There is one package, [Wasmtime 51.0.2](https://www.nuget.org/packages/Wasmtime/51.0.2), including native libraries for x64 and ARM64 on Windows, macOS and Linux. Its NuGet content hash is locked in the root `packages.lock.json`. The local copy is unmodified. Keep it with the source when building offline.

`naiad.wasm.gz` is a compressed WebAssembly library, embedded into the .NET assembly. It contains Naiad 0.2.1, its layout and raster libraries, Kurbo geometry, PNG/GIF codecs, and [the bindings](adapter/src/lib.rs). It has no host imports. The [C# host](../Naiad.cs) compiles the module once per process and creates a fresh store with memory and execution limits for each call. The module receives JSON via linear memory. Its response is JSON or a raster payload with two little-endian 32-bit dimensions followed by the encoded bytes. The upper bit of the result flags a UTF-8 error. The store owns the allocations for the lifetime of the call.

The C# application implements the Kermode syntax, flowchart styling, manual placement, walkthroughs, editor service, CLI and export logic. It does not launch the Rust application or call Cargo. Only rebuilding the rendering library itself requires Rust. Source and pinned dependencies are included for that maintenance task.

## Rebuild the WebAssembly library

From this directory, using Rust 1.100.1 and gzip, run

```sh
rustup target add wasm32-unknown-unknown
cargo build --manifest-path adapter/Cargo.toml --locked --target wasm32-unknown-unknown --release
gzip -nc9 adapter/target/wasm32-unknown-unknown/release/naiad_adapter.wasm > naiad.wasm.gz
```

The Cargo dependencies must be available when rebuilding the module. Check the third-party notices under `licenses/` when updating versions. Rerun the .NET tests at the repository root after changing either dependency.

## SHA-256 of the bundled files

```text
68e93d4cb13929503f0a78868708c00c67a5de59c0338b972c12390d1dc54e9c  naiad.wasm.gz
220ecb138af42a970aa9d6fcba267ac9dff8121621884b7960f91df9bf94b9d9  packages/wasmtime.51.0.2.nupkg
```
