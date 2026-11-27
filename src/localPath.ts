import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { fileURLToPath } from 'url';
import * as vscode from 'vscode';

export type SvgaTarget =
    | { kind: 'remote'; url: string; start: number; end: number }
    | { kind: 'local'; filePath: string; start: number; end: number };

const QUOTED_RE = /(["'`])([^"'`\r\n]+?)\1/g;
const ANY_SCHEME_RE = /[a-z][a-z0-9+.-]*:\/\/[^\s'"`<>()[\]{}]+/gi;
const REMOTE_SVGA_RE = /^https?:\/\/[^\s'"`<>()[\]{}]+?\.svga(?:\?[^\s'"`<>()[\]{}]*)?(?![\w.])/i;
const FILE_SVGA_RE = /^file:\/\/[^\s'"`<>()[\]{}]+?\.svga(?:[?#][^\s'"`<>()[\]{}]*)?(?![\w.])/i;
const QUOTED_FILE_SVGA_RE = /^file:\/\/.+\.svga(?:[?#].*)?$/i;
const LOCAL_PATH_RE = /(?:[A-Za-z]:[\\/]|~\/|\.\.?[\\/]|\/)?(?:[^\s'"`<>()[\]{}=,;:*?|]+[\\/])*[^\s'"`<>()[\]{}=,;:*?|/\\]+\.svga(?![\w.])/gi;

/** 在光标位置查找可预览的远程 .svga 链接或存在的本地 .svga 文件 */
export function findSvgaTargetAtPosition(
    doc: vscode.TextDocument,
    pos: vscode.Position,
): SvgaTarget | undefined {
    const line = doc.lineAt(pos.line).text;

    // 1. 先检查带引号的字符串，支持包含空格的 file:// URL 或本地路径
    for (const m of line.matchAll(QUOTED_RE)) {
        const inner = m[2];
        const innerStart = m.index! + 1;
        const innerEnd = innerStart + inner.length;
        if (pos.character < innerStart || pos.character > innerEnd) {
            continue;
        }
        if (/^https?:\/\//i.test(inner)) {
            break;
        }
        if (QUOTED_FILE_SVGA_RE.test(inner)) {
            const filePath = fileUrlToLocalPath(inner);
            return filePath && isExistingFile(filePath)
                ? { kind: 'local', filePath, start: innerStart, end: innerEnd }
                : undefined;
        }
        if (/\s/.test(inner) && !inner.includes('://') && /\.svga$/i.test(inner)) {
            const filePath = resolveExistingLocalFile(inner, doc);
            if (filePath) {
                return { kind: 'local', filePath, start: innerStart, end: innerEnd };
            }
            // 可能是 "loaded ./a.svga" 这类带说明的句子，继续交给第 3 步匹配其中的路径片段
        }
    }

    // 2. 再检查任意 scheme:// URL，避免 ftp://、custom:// 等末尾被当成本地相对路径
    for (const m of line.matchAll(ANY_SCHEME_RE)) {
        const start = m.index!;
        const token = m[0];
        if (pos.character < start || pos.character > start + token.length) {
            continue;
        }
        if (/^https?:\/\//i.test(token)) {
            const remoteMatch = REMOTE_SVGA_RE.exec(token);
            if (remoteMatch && pos.character <= start + remoteMatch[0].length) {
                return { kind: 'remote', url: remoteMatch[0], start, end: start + remoteMatch[0].length };
            }
            return undefined;
        }
        if (/^file:\/\//i.test(token)) {
            const fileMatch = FILE_SVGA_RE.exec(token);
            if (fileMatch && pos.character <= start + fileMatch[0].length) {
                const filePath = fileUrlToLocalPath(fileMatch[0]);
                if (filePath && isExistingFile(filePath)) {
                    return { kind: 'local', filePath, start, end: start + fileMatch[0].length };
                }
            }
            return undefined;
        }
        return undefined;
    }

    // 3. 最后检查无引号的本地文件路径（绝对路径、相对当前文件、相对工作区）
    for (const m of line.matchAll(LOCAL_PATH_RE)) {
        const start = m.index!;
        const end = start + m[0].length;
        if (pos.character < start || pos.character > end) {
            continue;
        }
        const filePath = resolveExistingLocalFile(m[0], doc);
        return filePath ? { kind: 'local', filePath, start, end } : undefined;
    }

    return undefined;
}

function fileUrlToLocalPath(raw: string): string | undefined {
    try {
        const parsed = new URL(raw);
        if (parsed.protocol !== 'file:') {
            return undefined;
        }
        return fileURLToPath(parsed);
    } catch {
        return undefined;
    }
}

function resolveExistingLocalFile(rawPath: string, doc: vscode.TextDocument): string | undefined {
    const variants = rawPath.includes('\\\\')
        ? [rawPath, rawPath.replace(/\\\\/g, '\\')]
        : [rawPath];
    const seen = new Set<string>();
    for (const variant of variants) {
        for (const candidate of candidatePaths(variant, doc)) {
            const normalized = path.resolve(candidate);
            if (seen.has(normalized)) {
                continue;
            }
            seen.add(normalized);
            if (isExistingFile(normalized)) {
                return normalized;
            }
        }
    }
    return undefined;
}

function candidatePaths(rawPath: string, doc: vscode.TextDocument): string[] {
    const candidates: string[] = [];
    const docDir = doc.uri.scheme === 'file' ? path.dirname(doc.uri.fsPath) : undefined;
    const docFolder = vscode.workspace.getWorkspaceFolder(doc.uri);
    const allFolders = vscode.workspace.workspaceFolders ?? [];
    const orderedFolders = docFolder
        ? [docFolder, ...allFolders.filter(f => f.uri.toString() !== docFolder.uri.toString())]
        : allFolders;

    if (rawPath.startsWith('~/')) {
        candidates.push(path.join(os.homedir(), rawPath.slice(2)));
        return candidates;
    }

    if (/^[A-Za-z]:[\\/]/.test(rawPath)) {
        candidates.push(path.normalize(rawPath));
        return candidates;
    }

    if (rawPath.startsWith('/')) {
        candidates.push(path.normalize(rawPath));
        const stripped = rawPath.replace(/^\/+/, '');
        for (const folder of orderedFolders) {
            candidates.push(path.join(folder.uri.fsPath, stripped));
        }
        return candidates;
    }

    if (/^\.\.?[\\/]/.test(rawPath)) {
        if (docDir) {
            candidates.push(path.resolve(docDir, rawPath));
        } else {
            for (const folder of orderedFolders) {
                candidates.push(path.resolve(folder.uri.fsPath, rawPath));
            }
        }
        return candidates;
    }

    // 不带 ./ 的相对路径：先尝试当前文件目录，再尝试工作区根目录
    if (docDir) {
        candidates.push(path.resolve(docDir, rawPath));
    }
    for (const folder of orderedFolders) {
        candidates.push(path.resolve(folder.uri.fsPath, rawPath));
    }
    return candidates;
}

function isExistingFile(filePath: string): boolean {
    try {
        return fs.statSync(filePath).isFile();
    } catch {
        return false;
    }
}
