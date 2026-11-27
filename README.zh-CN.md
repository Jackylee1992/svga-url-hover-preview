# SVGA 链接悬停预览

[English](https://github.com/Jackylee1992/svga-url-hover-preview/blob/main/README.md) | **简体中文**

鼠标悬停在**任意文件**里的在线 `.svga` 链接上，直接在悬停框里看动画——不用打开浏览器、不用播放器、不用手动下载文件。

![悬停预览](images/hover-zh-cn.png)

[SVGA](https://github.com/svga/SVGA-Format) 是移动端（iOS / Android / Web）常用的矢量 + 位图动画格式。动画地址在代码里通常只是一串字符串，很难分清哪个是哪个，这个插件把它们直接渲染出来。

## 功能

- **悬停即看动画**：逐帧渲染成动图（APNG）显示在悬停框中；背景是棋盘格，白色或透明元素在深色、浅色主题下都看得清。
- **元信息一目了然**：画布尺寸、帧数、fps、时长、文件大小、SVGA 版本。
- **所有语言都能用**：Lua、Swift、Objective-C、Kotlin、Java、JS/TS、JSON、YAML、Markdown……只要包含 `http(s)://….svga` 链接即可（支持带 query）。
- **渲染还原度高**：位图、矢量图形（path / rect / ellipse，填充、描边、虚线）、裁剪路径、`KEEP` 帧、位图遮罩和矢量遮罩。
- **本地缓存**：每个链接只下载一次；原始文件和渲染好的预览图都存在磁盘上，重启后仍然有效；同一链接的并发悬停只触发一次下载。
- **资源占用低**
  - 渲染在独立子进程里进行，不卡编辑器，原生代码即使崩溃也不影响扩展宿主。
  - 渲染进程**空闲 30 秒后自动退出**，看完预览后 SVGA 数据和渲染缓冲区不会常驻内存。
  - 峰值内存有上限（按像素预算抽帧）；下载限制 30 MB / 20 秒；单次渲染 30 秒超时。
- **多语言**：English、简体中文（跟随 VS Code 显示语言）。

## 使用

1. 安装插件。
2. 鼠标悬停在任意 `.svga` 链接上。首次悬停会下载并渲染（通常不到 1 秒），之后再悬停直接读缓存。

| 命令 | 说明 |
| --- | --- |
| `SVGA Preview: 清除 SVGA 预览缓存` | 删除全部缓存文件，例如 CDN 上同一链接的文件被替换后。 |

| 设置 | 默认值 | 说明 |
| --- | --- | --- |
| `svgaPreview.maxSize` | `180` | 预览图最大高度（像素），宽度最多为该值的 1.6 倍。VS Code 悬停框高度约 250px，设得更大需要滚动查看。 |

## 缓存

缓存在 VS Code 为本插件分配的全局存储目录（`…/globalStorage/jackylee1992.svga-url-hover-preview/cache`）：

- `<sha1(url)>.svga`：原始文件
- `<sha1(url)>@<尺寸>.r<N>.png / .json`：渲染好的预览图和元信息

缓存不会自动清理，需要时执行 **清除 SVGA 预览缓存** 命令。

## 限制

- 只支持 **SVGA 2.x**；SVGA 1.x（zip 格式）会提示不支持。
- 忽略音频轨道和运行时动态替换的图片 / 文字。
- 较长的动画在预览中最多抽取 90 帧。
- 渲染依赖原生画布库 [`@napi-rs/canvas`](https://github.com/Brooooooklyn/canvas)，因此按平台分别发布：macOS（Apple 芯片 / Intel）、Windows（x64 / ARM64）、Linux（x64 / ARM64 / ARMhf）、Alpine（x64 / ARM64）。

## 隐私

插件只会下载你悬停的链接，不收集任何遥测数据。

## 开发

```bash
npm install
npm test                    # 用本机 VS Code 跑集成测试，英文、中文各一轮（隔离的 user-data-dir）
npm run package:all         # 为所有平台打包 .vsix 到 dist/
```

## 许可证

[MIT](LICENSE)
