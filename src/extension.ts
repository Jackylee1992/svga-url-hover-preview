import * as vscode from 'vscode';
import * as path from 'path';
import { SvgaPreviewCache } from './cache';
import { SvgaEditorProvider, VIEW_TYPE } from './editor';
import { describeMeta, formatBytes } from './format';
import { findSvgaTargetAtPosition } from './localPath';

export interface SvgaExtensionApi {
    getEditorHtml: (uri: vscode.Uri) => string | undefined;
    cacheDir: string;
}

export function activate(context: vscode.ExtensionContext): SvgaExtensionApi {
    const cache = new SvgaPreviewCache(
        path.join(context.globalStorageUri.fsPath, 'cache'),
        context.asAbsolutePath(path.join('out', 'renderProcess.js')),
    );
    const editorProvider = new SvgaEditorProvider(cache);
    context.subscriptions.push(
        { dispose: () => cache.dispose() },
        vscode.languages.registerHoverProvider([{ scheme: 'file' }, { scheme: 'untitled' }], {
            provideHover: (doc, pos) => provideHover(cache, doc, pos),
        }),
        vscode.window.registerCustomEditorProvider(VIEW_TYPE, editorProvider, {
            webviewOptions: { retainContextWhenHidden: false },
        }),
        vscode.commands.registerCommand('svgaPreview.clearCache', () => {
            const freed = cache.clear();
            vscode.window.showInformationMessage(vscode.l10n.t('SVGA preview cache cleared ({0})', formatBytes(freed)));
        }),
    );
    return {
        getEditorHtml: uri => editorProvider.getHtml(uri),
        cacheDir: cache.cacheDir,
    };
}

export function deactivate(): void {}

async function provideHover(
    cache: SvgaPreviewCache, doc: vscode.TextDocument, pos: vscode.Position,
): Promise<vscode.Hover | undefined> {
    const target = findSvgaTargetAtPosition(doc, pos);
    if (!target) {
        return undefined;
    }
    const range = new vscode.Range(pos.line, target.start, pos.line, target.end);
    const maxSize = vscode.workspace.getConfiguration('svgaPreview').get<number>('maxSize', 180);
    const md = new vscode.MarkdownString();
    try {
        const { pngPath, meta } = target.kind === 'remote'
            ? await cache.get(target.url, maxSize)
            : await cache.getLocal(target.filePath, maxSize);
        // 元信息放在图片上方；图片写明宽高，否则悬停框在图片加载前就定了高度，下方内容会被裁掉
        md.appendText(describeMeta(meta));
        md.appendMarkdown(`\n\n![SVGA preview](${vscode.Uri.file(pngPath).toString()}`
            + `|width=${meta.previewWidth},height=${meta.previewHeight})`);
    } catch (e) {
        md.appendText(vscode.l10n.t('SVGA preview failed: {0}', (e as Error).message));
    }
    return new vscode.Hover(md, range);
}
