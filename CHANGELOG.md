# Changelog

## 0.2.1

- Renamed display name to **SVGA Animation Preview** (English) / **SVGA 动画预览** (Simplified Chinese) to reflect both online URL and local `.svga` file preview support (Marketplace extension ID remains `jackylee1992.svga-url-hover-preview` for seamless updates).
- Updated extension icon to highlight `.svga` link hover preview.

## 0.2.0

- Hover preview for local `.svga` paths in code: absolute paths, paths relative to the current file (`./`, `../`), workspace-relative paths, and `file://` URLs. Missing local paths stay silent.
- Built-in readonly `.svga` file viewer (`Open With… → SVGA Preview`, registered with `"priority": "option"` to coexist cleanly with other SVGA viewers), showing the animated preview and detailed metadata, with automatic refresh when the file changes on disk.
- Local `.svga` files are read in place (never copied into the cache directory), and rendered previews are keyed by file path, modification time (`mtime`), and file size.
- Updated English and Simplified Chinese localizations.

## 0.1.0

- Initial release.
- Animated hover preview for online `.svga` (SVGA 2.x) URLs in any file.
- Bitmaps, vector shapes, clip paths, `KEEP` frames, bitmap / vector mattes.
- Disk cache of original files and rendered previews; `Clear SVGA Preview Cache` command.
- Rendering in a separate process that exits after 30 s idle; bounded peak memory, download size/time limits, render timeout.
- English and Simplified Chinese.
