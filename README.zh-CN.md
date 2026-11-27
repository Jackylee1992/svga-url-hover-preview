# SVGA 链接悬停预览

[English](https://github.com/Jackylee1992/svga-url-hover-preview/blob/main/README.md) | **简体中文**

鼠标悬停在**任意文件**里的在线 `.svga` 链接或本地 `.svga` 文件路径上，直接在悬停框里看动画；也可以在 VS Code 中直接打开 `.svga` 文件预览——不用打开浏览器、不用外部播放器、不用手动下载。

![悬停预览](images/hover-zh-cn.png)

[SVGA](https://github.com/svga/SVGA-Format) 是移动端（iOS / Android / Web）常用的矢量 + 位图动画格式。动画地址和资源路径在代码里通常只是一串字符串，很难分清哪个是哪个，这个插件把它们直接渲染出来。

## 功能

- **悬停即看动画**：逐帧渲染成动图（APNG）显示在悬停框中；背景是棋盘格，白色或透明元素在深色、浅色主题下都看得清。
- **支持在线链接与本地路径**：支持 `http(s)://….svga` 链接（可带 query）、`file://` URL、绝对路径、相对当前文件的路径（`./a.svga`、`../res/a.svga`）以及相对工作区根目录的路径（`assets/a.svga`、`/assets/a.svga`）。不存在的本地路径静默跳过，不报错刷屏。
- **内置 `.svga` 文件预览器**：在 VS Code 中通过 **打开方式… → SVGA 预览** 直接打开本地 `.svga` 文件，查看更大的动画预览图及完整元信息（画布尺寸、帧数、帧率、时长、文件大小、版本、图层数、位图数）；文件在磁盘被修改后会自动刷新。
- **元信息一目了然**：画布尺寸、帧数、fps、时长、文件大小、SVGA 版本。
- **所有语言都能用**：Lua、Swift、Objective-C、Kotlin、Java、JS/TS、JSON、YAML、Markdown……只要包含 `.svga` 链接或路径即可。
- **渲染还原度高**：位图、矢量图形（path / rect / ellipse，填充、描边、虚线）、裁剪路径、`KEEP` 帧、位图遮罩和矢量遮罩。
- **智能本地缓存**：在线链接只下载一次；本地文件**不会复制进缓存目录**，渲染结果按「路径 + 修改时间（mtime）+ 文件大小」缓存，文件修改后自动重新渲染；并发请求自动去重。
- **资源占用低**
  - 渲染在独立子进程里进行，不卡编辑器，原生代码即使崩溃也不影响扩展宿主。
  - 渲染进程**空闲 30 秒后自动退出**，看完预览后 SVGA 数据和渲染缓冲区不会常驻内存。
  - 峰值内存有上限（按像素预算抽帧）；下载 / 本地文件限制 30 MB、下载超时 20 秒、单次渲染 30 秒超时。
- **多语言**：English、简体中文（跟随 VS Code 显示语言）。

## 使用

### 悬停预览

1. 安装插件。
2. 鼠标悬停在代码中的任意 `.svga` 链接或本地 `.svga` 路径上。首次预览会完成下载（远程链接）并渲染（通常不到 1 秒），之后再悬停直接命中磁盘缓存。

### 直接打开 `.svga` 文件

在资源管理器中右键 `.svga` 文件（或在已打开标签页中选择 **重新打开编辑器方式…**），选择 **SVGA 预览**。

> **与其他 SVGA 插件共存说明：** 本插件注册 `.svga` 自定义编辑器时使用 `"priority": "option"`，不会抢占或冲突你已安装的其他 SVGA 预览插件（例如 `nomeleel.svga-preview`）。如果你希望点击 `.svga` 文件时默认使用本插件打开，可在 VS Code 的 `settings.json` 中添加：
>
> ```json
> "workbench.editorAssociations": {
>   "*.svga": "svgaPreview.viewer"
> }
> ```

| 命令 | 说明 |
| --- | --- |
| `SVGA Preview: 清除 SVGA 预览缓存` | 删除全部缓存文件，例如 CDN 上同一链接的文件被替换后。 |

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `svgaPreview.maxSize` | `180` | 悬停预览图最大高度（像素），宽度最多为该值的 1.6 倍。VS Code 悬停框高度约 250px，设得更大需要滚动查看。 |

## 缓存

缓存在 VS Code 为本插件分配的全局存储目录（`…/globalStorage/jackylee1992.svga-url-hover-preview/cache`）：

- `<sha1(url)>.svga`：缓存在本地的在线原始文件（本地 `.svga` 文件直接原地读取，不复制进此目录）
- `<sha1(key)>@<尺寸>.r<N>.png / .json`：渲染好的预览图和元信息（本地文件的 `<key>` 包含文件路径、`mtime` 与文件大小）

缓存不会自动清理，需要时执行 **清除 SVGA 预览缓存** 命令。

## 限制

- 只支持 **SVGA 2.x**；SVGA 1.x（zip 格式）会提示不支持。
- 忽略音频轨道和运行时动态替换的图片 / 文字。
- 较长的动画在预览中最多抽取 90 帧。
- 渲染依赖原生画布库 [`@napi-rs/canvas`](https://github.com/Brooooooklyn/canvas)，因此按平台分别发布：macOS（Apple 芯片 / Intel）、Windows（x64 / ARM64）、Linux（x64 / ARM64 / ARMhf）、Alpine（x64 / ARM64）。

## 隐私

插件只会下载你悬停的远程链接，以及读取你悬停或打开的本地 `.svga` 文件，不收集任何遥测数据。

## 开发

```bash
npm install
npm test                    # 用本机 VS Code 跑集成测试，英文、中文各一轮（隔离的 user-data-dir）
npm run package:all         # 为所有平台打包 .vsix 到 dist/
```

## 许可证

[MIT](LICENSE)
