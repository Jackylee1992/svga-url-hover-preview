import * as vscode from 'vscode';
import * as path from 'path';
import { SvgaPreviewCache } from './cache';
import type { SvgaMeta } from './render';

// 匹配 http(s) 开头、以 .svga 结尾（可带 query）的链接
const SVGA_URL_RE = /https?:\/\/[^\s'"`<>()[\]{}]+?\.svga(?:\?[^\s'"`<>()[\]{}]*)?(?![\w.])/gi;

export function activate(context: vscode.ExtensionContext): void {
    const cache = new SvgaPreviewCache(
        path.join(context.globalStorageUri.fsPath, 'cache'),
        context.asAbsolutePath(path.join('out', 'renderProcess.js')),
    );
    context.subscriptions.push(
        { dispose: () => cache.dispose() },
        vscode.languages.registerHoverProvider([{ scheme: 'file' }, { scheme: 'untitled' }], {
            provideHover: (doc, pos) => provideHover(cache, doc, pos),
        }),
        vscode.commands.registerCommand('svgaPreview.clearCache', () => {
            const freed = cache.clear();
            vscode.window.showInformationMessage(vscode.l10n.t('SVGA preview cache cleared ({0})', formatBytes(freed)));
        }),
    );
}

export function deactivate(): void {}

async function provideHover(
    cache: SvgaPreviewCache, doc: vscode.TextDocument, pos: vscode.Position,
): Promise<vscode.Hover | undefined> {
    const line = doc.lineAt(pos.line).text;
    for (const m of line.matchAll(SVGA_URL_RE)) {
        const start = m.index!;
        const end = start + m[0].length;
        if (pos.character < start || pos.character > end) {
            continue;
        }
        const range = new vscode.Range(pos.line, start, pos.line, end);
        const maxSize = vscode.workspace.getConfiguration('svgaPreview').get<number>('maxSize', 180);
        const md = new vscode.MarkdownString();
        try {
            const { pngPath, meta } = await cache.get(m[0], maxSize);
            // 元信息放在图片上方；图片写明宽高，否则悬停框在图片加载前就定了高度，下方内容会被裁掉
            md.appendText(describe(meta));
            md.appendMarkdown(`\n\n![SVGA preview](${vscode.Uri.file(pngPath).toString()}`
                + `|width=${meta.previewWidth},height=${meta.previewHeight})`);
        } catch (e) {
            md.appendText(vscode.l10n.t('SVGA preview failed: {0}', (e as Error).message));
        }
        return new vscode.Hover(md, range);
    }
    return undefined;
}

function describe(meta: SvgaMeta): string {
    return vscode.l10n.t('{0}×{1} · {2} frames · {3} fps · {4}s · {5} · v{6}',
        meta.width, meta.height, meta.frames, meta.fps, (meta.frames / meta.fps).toFixed(2),
        formatBytes(meta.fileSize), meta.version);
}

function formatBytes(n: number): string {
    return n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`;
}
