# Build Gamblium from the source

```
cargo build --release
target\release\gamblium.exe install
```

Needs Rust (stable, MSVC), Python 3.10+ with Pillow and numpy (for the rebranding), and Brave
installed. `gamblium install` puts the programs in your user folder and makes the rebranded copy
of Brave by itself.

| Part | What it is |
|---|---|
| `crates/gamblium` | Launcher, native helper, installer, rebrander, updater, agent bridge, session packer, pen-test tools |
| `crates/gamblium-dl` | The downloader: HTTP(S) with adaptive connections and mirrors, torrents and magnets |
| `crates/gamblium-lyrics` | The synced lyrics strip |
| `crates/gamblium-pdf` | The PDF engine, built for WebAssembly |
| `extension/` | The companion extension: freezing, sleeping, Tabs and memory, New Tab, Sessions, Downloads, Settings, the agent commands |
| `tools/rebrand/` | Puts Gamblium's mark and name into the private copy of Brave |
| `presets/` | Debloat, new-profile and theme presets |
| `tools/` | Benchmarks and end-to-end checks against a real browser |
