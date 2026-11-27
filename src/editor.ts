import * as path from 'path';
import * as vscode from 'vscode';
import { SvgaPreviewCache } from './cache';
import { describeMeta, formatBytes } from './format';
import type { SvgaMeta } from './render';

export const VIEW_TYPE = 'svgaPreview.viewer';
/** 打开独立预览标签页时的最小画布基准高度，兼顾清晰度与像素预算 */
const EDITOR_MIN_MAX_SIZE = 360;

interface SvgaDocument extends vscode.CustomDocument {
    readonly uri: vscode.Uri;
}

/** 只读自定义编辑器：直接打开本地 .svga 文件时展示动画预览图与元信息 */
export class SvgaEditorProvider implements vscode.CustomReadonlyEditorProvider<SvgaDocument> {
    private readonly panels = new Map<string, vscode.WebviewPanel>();

    constructor(private readonly cache: SvgaPreviewCache) {}

    /** 读取当前打开面板的 HTML（供集成测试校验） */
    getHtml(uri: vscode.Uri): string | undefined {
        return this.panels.get(uri.toString())?.webview.html;
    }

    openCustomDocument(uri: vscode.Uri): SvgaDocument {
        return { uri, dispose: () => {} };
    }

    resolveCustomEditor(document: SvgaDocument, webviewPanel: vscode.WebviewPanel): void {
        const key = document.uri.toString();
        this.panels.set(key, webviewPanel);

        webviewPanel.webview.options = {
            enableScripts: false,
            localResourceRoots: [vscode.Uri.file(this.cache.cacheDir)],
        };

        let disposed = false;
        let seq = 0;

        const render = async (showLoading: boolean) => {
            const mySeq = ++seq;
            if (document.uri.scheme !== 'file') {
                webviewPanel.webview.html = renderMessageHtml(
                    webviewPanel.webview,
                    path.basename(document.uri.path),
                    vscode.l10n.t('Only local files are supported'),
                    true,
                );
                return;
            }
            if (showLoading) {
                webviewPanel.webview.html = renderMessageHtml(
                    webviewPanel.webview,
                    path.basename(document.uri.fsPath),
                    vscode.l10n.t('Loading SVGA preview…'),
                    false,
                );
            }
            const configured = vscode.workspace.getConfiguration('svgaPreview').get<number>('maxSize', 180);
            const maxSize = Math.max(EDITOR_MIN_MAX_SIZE, configured);
            try {
                const { pngPath, meta } = await this.cache.getLocal(document.uri.fsPath, maxSize);
                if (disposed || mySeq !== seq) {
                    return;
                }
                const imgUri = webviewPanel.webview.asWebviewUri(vscode.Uri.file(pngPath)).toString();
                webviewPanel.webview.html = renderPreviewHtml(
                    webviewPanel.webview,
                    path.basename(document.uri.fsPath),
                    imgUri,
                    meta,
                );
            } catch (e) {
                if (disposed || mySeq !== seq) {
                    return;
                }
                webviewPanel.webview.html = renderMessageHtml(
                    webviewPanel.webview,
                    path.basename(document.uri.fsPath),
                    vscode.l10n.t('SVGA preview failed: {0}', (e as Error).message),
                    true,
                );
            }
        };

        let watcher: vscode.FileSystemWatcher | undefined;
        if (document.uri.scheme === 'file') {
            const dir = path.dirname(document.uri.fsPath);
            const base = path.basename(document.uri.fsPath);
            watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(dir, base));
            watcher.onDidChange(() => { void render(false); });
            watcher.onDidCreate(() => { void render(false); });
        }

        webviewPanel.onDidDispose(() => {
            disposed = true;
            if (this.panels.get(key) === webviewPanel) {
                this.panels.delete(key);
            }
            watcher?.dispose();
        });

        void render(true);
    }
}

function renderPreviewHtml(
    webview: vscode.Webview,
    fileName: string,
    imgUri: string,
    meta: SvgaMeta,
): string {
    const summary = describeMeta(meta);
    const items: Array<[string, string]> = [
        [vscode.l10n.t('Canvas'), `${meta.width}×${meta.height}`],
        [vscode.l10n.t('Frames'), String(meta.frames)],
        [vscode.l10n.t('FPS'), String(meta.fps)],
        [vscode.l10n.t('Duration'), `${(meta.frames / meta.fps).toFixed(2)}s`],
        [vscode.l10n.t('File Size'), formatBytes(meta.fileSize)],
        [vscode.l10n.t('Version'), `v${meta.version}`],
        [vscode.l10n.t('Sprites'), String(meta.sprites)],
        [vscode.l10n.t('Images'), String(meta.images)],
    ];
    const grid = items
        .map(([label, value]) => `<div class="cell"><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(value)}</span></div>`)
        .join('');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src 'unsafe-inline';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(fileName)}</title>
<style>
  body {
    margin: 0;
    padding: 24px;
    color: var(--vscode-foreground);
    background: var(--vscode-editor-background);
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
  }
  .stage {
    padding: 16px;
    border-radius: 8px;
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.25));
    background: var(--vscode-sideBar-background, rgba(128,128,128,0.06));
    display: flex;
    justify-content: center;
    align-items: center;
    max-width: 100%;
  }
  .stage img {
    display: block;
    max-width: 100%;
    height: auto;
    border-radius: 4px;
  }
  .title {
    font-size: 1.1em;
    font-weight: 600;
    text-align: center;
  }
  .summary {
    color: var(--vscode-descriptionForeground);
    text-align: center;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 10px;
    width: min(640px, 100%);
  }
  .cell {
    padding: 10px 12px;
    border-radius: 6px;
    border: 1px solid var(--vscode-panel-border, rgba(128,128,128,0.22));
    background: var(--vscode-editorWidget-background, rgba(128,128,128,0.08));
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .label {
    font-size: 0.85em;
    color: var(--vscode-descriptionForeground);
  }
  .value {
    font-weight: 600;
  }
</style>
</head>
<body>
  <div class="title">${escapeHtml(fileName)}</div>
  <div class="stage">
    <img src="${escapeHtml(imgUri)}" width="${meta.previewWidth}" height="${meta.previewHeight}" alt="${escapeHtml(fileName)}">
  </div>
  <div class="summary">${escapeHtml(summary)}</div>
  <div class="grid">${grid}</div>
</body>
</html>`;
}

function renderMessageHtml(
    webview: vscode.Webview,
    fileName: string,
    message: string,
    isError: boolean,
): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource}; style-src 'unsafe-inline';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(fileName)}</title>
<style>
  body {
    margin: 0;
    padding: 32px;
    color: ${isError ? 'var(--vscode-errorForeground, #f14c4c)' : 'var(--vscode-descriptionForeground)'};
    background: var(--vscode-editor-background);
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .title {
    color: var(--vscode-foreground);
    font-weight: 600;
  }
</style>
</head>
<body>
  <div class="title">${escapeHtml(fileName)}</div>
  <div>${escapeHtml(message)}</div>
</body>
</html>`;
}

function escapeHtml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
