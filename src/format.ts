import * as vscode from 'vscode';
import type { SvgaMeta } from './render';

export function describeMeta(meta: SvgaMeta): string {
    return vscode.l10n.t('{0}×{1} · {2} frames · {3} fps · {4}s · {5} · v{6}',
        meta.width, meta.height, meta.frames, meta.fps, (meta.frames / meta.fps).toFixed(2),
        formatBytes(meta.fileSize), meta.version);
}

export function formatBytes(n: number): string {
    return n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(2)} MB`;
}
