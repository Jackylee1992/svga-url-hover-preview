# SVGA URL Hover Preview

**English** | [简体中文](https://github.com/Jackylee1992/svga-url-hover-preview/blob/main/README.zh-CN.md)

Hover over an online `.svga` URL in **any file** and see the animation right in the hover — no browser, no player, no downloading files by hand.

![Hover preview](images/hover-en.png)

[SVGA](https://github.com/svga/SVGA-Format) is a vector/bitmap animation format widely used in mobile apps (iOS / Android / Web). Animation URLs usually live in code as plain strings, which makes it hard to tell which animation is which. This extension renders them inline.

## Features

- **Animated preview on hover** — the SVGA is rendered frame by frame into an animated PNG and shown in the hover, with a checkerboard background so white or transparent elements stay visible in both light and dark themes.
- **Metadata at a glance** — canvas size, frame count, fps, duration, file size and SVGA version.
- **Works in any language** — Lua, Swift, Objective-C, Kotlin, Java, JS/TS, JSON, YAML, Markdown… anything that contains an `http(s)://….svga` URL (query strings supported).
- **Faithful rendering** — bitmaps, vector shapes (path / rect / ellipse, fill, stroke, dash), clip paths, `KEEP` frames, and bitmap / vector mattes.
- **Local cache** — each URL is downloaded once; the original file and the rendered preview are stored on disk and survive restarts. Concurrent hovers on the same URL share one download.
- **Light on resources**
  - Rendering runs in a separate process, so the editor never freezes and a crash can't take down the extension host.
  - The renderer **exits after 30 s idle** — no SVGA data or render buffers stay in memory after you've looked at a preview.
  - Peak memory is bounded (frame sampling under a pixel budget), downloads are capped at 30 MB / 20 s, and each render times out after 30 s.
- **Localized** — English and 简体中文 (follows VS Code's display language).

## Usage

1. Install the extension.
2. Hover over any `.svga` URL. The first hover downloads and renders (usually well under a second); later hovers are instant.

| Command | Description |
| --- | --- |
| `SVGA Preview: Clear SVGA Preview Cache` | Delete all cached files, e.g. when the file behind a URL has been replaced on the CDN. |

| Setting | Default | Description |
| --- | --- | --- |
| `svgaPreview.maxSize` | `180` | Maximum height (px) of the preview. Width is limited to 1.6× this value. VS Code hovers are about 250 px tall, so larger values need scrolling. |

## Cache

Files are stored under VS Code's global storage for this extension (`…/globalStorage/jackylee1992.svga-url-hover-preview/cache`):

- `<sha1(url)>.svga` — the original file
- `<sha1(url)>@<size>.r<N>.png / .json` — rendered preview and metadata

The cache is never cleaned automatically; use the **Clear SVGA Preview Cache** command.

## Limitations

- Only **SVGA 2.x** is supported. SVGA 1.x (zip-based) files show a "not supported" message.
- Audio tracks and dynamic (runtime-replaced) images/text are ignored.
- Long animations are sampled to at most 90 frames in the preview.
- Platform-specific builds are published for macOS (Apple Silicon / Intel), Windows (x64 / ARM64), Linux (x64 / ARM64 / ARMhf) and Alpine (x64 / ARM64), because rendering uses a native canvas library ([`@napi-rs/canvas`](https://github.com/Brooooooklyn/canvas)).

## Privacy

The extension only downloads the URLs you hover over. It sends no telemetry.

## License

[MIT](LICENSE)
