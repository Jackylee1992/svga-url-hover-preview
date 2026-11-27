import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import type { SvgaExtensionApi } from '../extension';

// 公开示例：https://github.com/svga/SVGA-Samples
const SAMPLES = 'https://raw.githubusercontent.com/svga/SVGA-Samples/master';
const URL_OK = `${SAMPLES}/heartbeat.svga`;
const URL_QUERY = `${SAMPLES}/matteBitmap.svga?v=1`;
const URL_404 = `${SAMPLES}/__not_exists__.svga`;
const URL_1X = `${SAMPLES}/Rocket.svga`;

const SOURCE = [
    `local ANIM = "${URL_OK}"`,
    `local WITH_QUERY = '${URL_QUERY}'`,
    `local BAD = "${URL_404}"`,
    `local PNG = "${SAMPLES}/not_svga.png"`,
    `local OLD = "${URL_1X}"`,
].join('\n');

// 同一套用例分别在英文和中文（--locale zh-cn）下跑，校验本地化文案
const ZH = vscode.env.language.toLowerCase().startsWith('zh');
const FAILED = ZH ? 'SVGA 预览失败：' : 'SVGA preview failed: ';
const FRAMES = ZH ? '帧' : 'frames';
const LABEL_FRAMES = ZH ? '帧数' : 'Frames';

async function hoverText(doc: vscode.TextDocument, line: number, character: number): Promise<string> {
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
        'vscode.executeHoverProvider', doc.uri, new vscode.Position(line, character));
    return hovers.flatMap(h => h.contents.map(c => (typeof c === 'string' ? c : c.value))).join('\n')
        .replace(/&nbsp;/g, ' ')
        .replace(/\\([\\`*_{}[\]()#+\-.!])/g, '$1'); // 还原 appendText 的 markdown 转义
}

function pngPathOf(md: string): string {
    const m = /!\[SVGA preview\]\((file:\/\/[^)|]+)\|width=\d+,height=\d+\)/.exec(md);
    assert.ok(m, `悬停内容里没有预览图：${md}`);
    return vscode.Uri.parse(m[1]).fsPath;
}

async function downloadSample(url: string, dest: string): Promise<void> {
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    assert.ok(res.ok, `下载示例失败 ${url}: HTTP ${res.status}`);
    const data = Buffer.from(await res.arrayBuffer());
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, data);
}

async function waitFor(fn: () => boolean, timeoutMs = 15_000, desc = 'condition'): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        if (fn()) {
            return;
        }
        await new Promise(r => setTimeout(r, 100));
    }
    throw new Error(`等待超时：${desc}`);
}

async function check(name: string, fn: () => Promise<void>) {
    try {
        await fn();
        console.log(`  ✓ ${name}`);
    } catch (e) {
        console.log(`  ✗ ${name}\n    ${(e as Error).message}`);
        throw e;
    }
}

export async function run(): Promise<void> {
    console.log(`  locale: ${vscode.env.language}`);
    const expected = process.env.SVGA_EXPECT_LOCALE;
    assert.ok(!expected || vscode.env.language.toLowerCase() === expected, `期望语言 ${expected}，实际 ${vscode.env.language}`);
    // 扩展在 onStartupFinished 激活，这里显式等它激活完成
    const ext = vscode.extensions.getExtension<SvgaExtensionApi>('jackylee1992.svga-url-hover-preview')!;
    const api = await ext.activate();
    const doc = await vscode.workspace.openTextDocument({ language: 'lua', content: SOURCE });
    const urlCol = (line: number) => doc.lineAt(line).text.indexOf('http') + 10;
    let firstPng = '';

    await check('悬停 https SVGA 链接显示动画预览和元信息', async () => {
        const md = await hoverText(doc, 0, urlCol(0));
        firstPng = pngPathOf(md);
        const png = fs.readFileSync(firstPng);
        assert.ok(png.includes(Buffer.from('acTL')), '预览图不是 APNG 动图');
        assert.ok(md.includes(`500×500 · 240 ${FRAMES} · 30 fps · 8.00s`), md);
    });

    await check('第二次悬停直接命中磁盘缓存，不重新下载和渲染', async () => {
        const dir = path.dirname(firstPng);
        const mtimes = () => fs.readdirSync(dir).map(f => `${f}:${fs.statSync(path.join(dir, f)).mtimeMs}`).sort();
        const before = mtimes();
        const t0 = Date.now();
        const md = await hoverText(doc, 0, urlCol(0));
        const ms = Date.now() - t0;
        assert.strictEqual(pngPathOf(md), firstPng);
        assert.deepStrictEqual(mtimes(), before, '缓存文件被重写了');
        assert.ok(ms < 500, `缓存命中耗时 ${ms}ms`);
        assert.ok(fs.readdirSync(dir).some(f => f.endsWith('.svga')), '原始 svga 没有缓存');
    });

    await check('带 query 的链接（单引号字符串）也能预览，含位图遮罩', async () => {
        const md = await hoverText(doc, 1, urlCol(1));
        assert.ok(fs.existsSync(pngPathOf(md)));
        assert.ok(md.includes(`400×400 · 30 ${FRAMES}`), md);
    });

    await check('SVGA 1.x 提示不支持', async () => {
        const md = await hoverText(doc, 4, urlCol(4));
        assert.ok(md.includes(`${FAILED}SVGA 1.x (zip) format is not supported`), md);
    });

    await check('404 链接显示失败原因', async () => {
        const md = await hoverText(doc, 2, urlCol(2));
        assert.ok(md.includes(`${FAILED}HTTP 404`), md);
    });

    await check('链接外 / 非 svga 链接不触发', async () => {
        assert.strictEqual(await hoverText(doc, 0, 2), '');
        assert.strictEqual(await hoverText(doc, 3, urlCol(3)), '');
    });

    await check('清除缓存命令清空缓存目录', async () => {
        await vscode.commands.executeCommand('svgaPreview.clearCache');
        assert.deepStrictEqual(fs.readdirSync(path.dirname(firstPng)), []);
        const md = await hoverText(doc, 0, urlCol(0));
        assert.ok(fs.existsSync(pngPathOf(md)), '清缓存后无法重新生成');
    });

    // --- 本地 .svga 文件预览与自定义编辑器测试 ---
    const wsFolder = vscode.workspace.workspaceFolders?.[0];
    assert.ok(wsFolder, '测试未打开工作区目录');
    const wsDir = wsFolder.uri.fsPath;

    const absHeartbeat = path.join(wsDir, 'assets', 'heartbeat.svga');
    const absMatte = path.join(wsDir, 'assets', 'matteBitmap.svga');
    const absRocket = path.join(wsDir, 'assets', 'Rocket.svga');
    const absSpaced = path.join(wsDir, 'assets', 'my dir', 'spaced.svga');
    const localCur = path.join(wsDir, 'src', 'code', 'local.svga');
    const localParent = path.join(wsDir, 'src', 'parent.svga');
    const localMutable = path.join(wsDir, 'src', 'code', 'mutable.svga');
    const demoLuaPath = path.join(wsDir, 'src', 'code', 'demo.lua');

    await downloadSample(URL_OK, absHeartbeat);
    await downloadSample(`${SAMPLES}/matteBitmap.svga`, absMatte);
    await downloadSample(URL_1X, absRocket);
    fs.mkdirSync(path.dirname(absSpaced), { recursive: true });
    fs.copyFileSync(absMatte, absSpaced);
    fs.mkdirSync(path.dirname(localCur), { recursive: true });
    fs.copyFileSync(absHeartbeat, localCur);
    fs.copyFileSync(absMatte, localParent);
    fs.copyFileSync(absHeartbeat, localMutable);

    const missingAbs = path.join(wsDir, 'assets', 'missing.svga');
    const localSource = [
        `local ABS = "${absHeartbeat}"`,
        `local REL_CUR = "./local.svga"`,
        `local REL_PAR = "../parent.svga"`,
        `local WS_REL = "assets/matteBitmap.svga"`,
        `local WS_SLASH = "/assets/matteBitmap.svga"`,
        `local FILE_URL = "${vscode.Uri.file(absHeartbeat).toString()}"`,
        `local FILE_URL_ENC = "${vscode.Uri.file(absSpaced).toString()}?v=1"`,
        `local QUOTED_SPACE = "../../assets/my dir/spaced.svga"`,
        `local MUTABLE = "./mutable.svga"`,
        `local LOCAL_1X = "assets/Rocket.svga"`,
        `local MISSING_ABS = "${missingAbs}"`,
        `local MISSING_REL = "./missing.svga"`,
        `local MISSING_PAR = "../missing.svga"`,
        `local MISSING_WS = "assets/does_not_exist.svga"`,
        `local MISSING_URL = "${vscode.Uri.file(missingAbs).toString()}"`,
    ].join('\n');
    fs.writeFileSync(demoLuaPath, localSource);
    const localDoc = await vscode.workspace.openTextDocument(vscode.Uri.file(demoLuaPath));
    const colOf = (lineIdx: number, token: string) => {
        const idx = localDoc.lineAt(lineIdx).text.indexOf(token);
        assert.ok(idx >= 0, `第 ${lineIdx} 行找不到 ${token}`);
        return idx + Math.floor(token.length / 2);
    };

    let absPng = '';
    await check('本地绝对路径悬停预览且不复制原始 svga 到缓存目录', async () => {
        await vscode.commands.executeCommand('svgaPreview.clearCache');
        const md = await hoverText(localDoc, 0, colOf(0, absHeartbeat));
        absPng = pngPathOf(md);
        assert.ok(fs.readFileSync(absPng).includes(Buffer.from('acTL')), '本地预览图不是 APNG');
        assert.ok(md.includes(`500×500 · 240 ${FRAMES} · 30 fps · 8.00s`), md);
        assert.ok(!fs.readdirSync(api.cacheDir).some(f => f.endsWith('.svga')), '本地 svga 不应被复制进缓存目录');
    });

    await check('本地文件第二次悬停直接命中缓存', async () => {
        const mtimes = () => fs.readdirSync(api.cacheDir).map(f => `${f}:${fs.statSync(path.join(api.cacheDir, f)).mtimeMs}`).sort();
        const before = mtimes();
        const t0 = Date.now();
        const md = await hoverText(localDoc, 0, colOf(0, absHeartbeat));
        const ms = Date.now() - t0;
        assert.strictEqual(pngPathOf(md), absPng);
        assert.deepStrictEqual(mtimes(), before, '本地缓存文件被重写了');
        assert.ok(ms < 500, `本地缓存命中耗时 ${ms}ms`);
    });

    await check('相对当前文件 / 工作区路径 / file:// URL 悬停预览', async () => {
        const cases: Array<[number, string, string]> = [
            [1, './local.svga', `500×500 · 240 ${FRAMES}`],
            [2, '../parent.svga', `400×400 · 30 ${FRAMES}`],
            [3, 'assets/matteBitmap.svga', `400×400 · 30 ${FRAMES}`],
            [4, '/assets/matteBitmap.svga', `400×400 · 30 ${FRAMES}`],
            [5, 'file://', `500×500 · 240 ${FRAMES}`],
            [6, 'spaced.svga', `400×400 · 30 ${FRAMES}`],
            [7, 'my dir/spaced.svga', `400×400 · 30 ${FRAMES}`],
        ];
        for (const [line, token, expectMeta] of cases) {
            const md = await hoverText(localDoc, line, colOf(line, token));
            assert.ok(fs.existsSync(pngPathOf(md)), `第 ${line} 行 ${token} 未生成预览图`);
            assert.ok(md.includes(expectMeta), `第 ${line} 行 ${token} 元信息不符：${md}`);
        }
    });

    await check('不存在的本地路径与 file:// URL 不弹悬停', async () => {
        assert.strictEqual(await hoverText(localDoc, 10, colOf(10, missingAbs)), '');
        assert.strictEqual(await hoverText(localDoc, 11, colOf(11, './missing.svga')), '');
        assert.strictEqual(await hoverText(localDoc, 12, colOf(12, '../missing.svga')), '');
        assert.strictEqual(await hoverText(localDoc, 13, colOf(13, 'does_not_exist.svga')), '');
        assert.strictEqual(await hoverText(localDoc, 14, colOf(14, 'file://')), '');
    });

    await check('本地 SVGA 1.x 文件提示不支持', async () => {
        const md = await hoverText(localDoc, 9, colOf(9, 'assets/Rocket.svga'));
        assert.ok(md.includes(`${FAILED}SVGA 1.x (zip) format is not supported`), md);
    });

    await check('本地文件修改后悬停预览自动刷新', async () => {
        const md1 = await hoverText(localDoc, 8, colOf(8, './mutable.svga'));
        const png1 = pngPathOf(md1);
        assert.ok(md1.includes(`500×500 · 240 ${FRAMES}`), md1);
        await new Promise(r => setTimeout(r, 50));
        fs.copyFileSync(absMatte, localMutable);
        const md2 = await hoverText(localDoc, 8, colOf(8, './mutable.svga'));
        const png2 = pngPathOf(md2);
        assert.notStrictEqual(png2, png1, '文件修改后应生成新的预览缓存');
        assert.ok(fs.readFileSync(png2).includes(Buffer.from('acTL')), '更新后的预览图不是 APNG');
        assert.ok(md2.includes(`400×400 · 30 ${FRAMES}`), md2);
    });

    await check('自定义编辑器打开 .svga 文件展示预览与元信息，修改后自动刷新', async () => {
        const mutableUri = vscode.Uri.file(localMutable);
        await vscode.commands.executeCommand('vscode.openWith', mutableUri, 'svgaPreview.viewer');
        const activeTab = vscode.window.tabGroups.activeTabGroup.activeTab;
        assert.ok(activeTab?.input instanceof vscode.TabInputCustom, '当前标签页不是 CustomEditor');
        assert.strictEqual(activeTab.input.viewType, 'svgaPreview.viewer');
        assert.strictEqual(activeTab.input.uri.fsPath, localMutable);

        await waitFor(() => {
            const html = api.getEditorHtml(mutableUri) ?? '';
            return html.includes('<img ') && html.includes('400×400') && html.includes(`30 ${FRAMES}`) && html.includes(LABEL_FRAMES);
        }, 15_000, '自定义编辑器初始预览渲染');

        await new Promise(r => setTimeout(r, 50));
        fs.copyFileSync(absHeartbeat, localMutable);
        await waitFor(() => {
            const html = api.getEditorHtml(mutableUri) ?? '';
            return html.includes('500×500') && html.includes(`240 ${FRAMES}`);
        }, 15_000, '自定义编辑器在文件修改后自动刷新');

        const rocketUri = vscode.Uri.file(absRocket);
        await vscode.commands.executeCommand('vscode.openWith', rocketUri, 'svgaPreview.viewer');
        await waitFor(() => {
            const html = api.getEditorHtml(rocketUri) ?? '';
            return html.includes(`${FAILED}SVGA 1.x (zip) format is not supported`);
        }, 15_000, '自定义编辑器展示 SVGA 1.x 不支持提示');

        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    });
}
