// 人工目检用：打开含 svga 链接的编辑器，光标放到链接上并弹出悬停，停留一段时间供截图
import * as vscode from 'vscode';

export async function run(): Promise<void> {
    await vscode.extensions.getExtension('jackylee1992.svga-url-hover-preview')!.activate();
    const url = process.env.SVGA_VISUAL_URL ?? 'https://raw.githubusercontent.com/svga/SVGA-Samples/master/angel.svga';
    const doc = await vscode.workspace.openTextDocument({ language: 'lua', content: `\n\nlocal SVGA_URL = "${url}"\n` });
    const editor = await vscode.window.showTextDocument(doc);
    const col = doc.lineAt(2).text.indexOf('http') + 20;
    editor.selection = new vscode.Selection(2, col, 2, col);
    // 先预热缓存，避免弹窗一直显示"正在加载"
    await vscode.commands.executeCommand('vscode.executeHoverProvider', doc.uri, new vscode.Position(2, col));
    await vscode.commands.executeCommand('editor.action.showHover');
    await new Promise(r => setTimeout(r, Number(process.env.SVGA_VISUAL_WAIT_MS ?? 12000)));
}
