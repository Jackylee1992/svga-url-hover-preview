import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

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
    await vscode.extensions.getExtension('jackylee1992.svga-url-hover-preview')!.activate();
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
}
