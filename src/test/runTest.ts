import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFileSync } from 'child_process';
import { runTests } from '@vscode/test-electron';

// 用本机已安装的 VS Code 跑集成测试（独立 user-data-dir，禁用其他扩展，不影响日常配置）
const VSCODE = process.env.VSCODE_PATH ?? '/Applications/Visual Studio Code.app/Contents/MacOS/Code';
const VSCODE_CLI = path.resolve(VSCODE, '../../Resources/app/bin/code');
const ZH_PACK = 'MS-CEINTL.vscode-language-pack-zh-hans';

/**
 * 返回某个语言下的启动参数。非英文需要语言包，否则 VS Code 会忽略 --locale；
 * 语言包的登记文件写在 user-data-dir 里，所以中文用固定的 user-data-dir + 独立扩展目录（都在仓库的 .vscode-test 下）。
 */
function launchArgsFor(locale: string): { args: string[]; cleanup: () => void } {
    const workspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svga-preview-ws-'));
    if (locale === 'en') {
        const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'svga-preview-test-'));
        return {
            args: [workspaceDir, '--disable-extensions', '--user-data-dir', userDataDir],
            cleanup: () => {
                fs.rmSync(userDataDir, { recursive: true, force: true });
                fs.rmSync(workspaceDir, { recursive: true, force: true });
            },
        };
    }
    // 注意：语言包刚装好后的第一次启动 VS Code 仍是英文，suite 会因语言不符报错，再跑一次即可；
    // macOS 上 Unix socket 路径不能超过 103 字节，仓库路径过深时把 user-data-dir 放到 os.tmpdir()
    const root = path.resolve(__dirname, '../../.vscode-test');
    const extDir = path.join(root, `extensions-${locale}`);
    const localUserDataDir = path.join(root, `user-data-${locale}`);
    const userDataDir = path.join(localUserDataDir, '1.14-main.sock').length < 100
        ? localUserDataDir
        : path.join(os.tmpdir(), `svga-ud-${locale}`);
    if (!fs.existsSync(path.join(userDataDir, 'languagepacks.json'))) {
        execFileSync(VSCODE_CLI, ['--extensions-dir', extDir, '--user-data-dir', userDataDir,
            '--install-extension', ZH_PACK], { stdio: 'inherit' });
    }
    // 每次从空缓存开始
    fs.rmSync(path.join(userDataDir, 'User', 'globalStorage'), { recursive: true, force: true });
    return {
        args: [workspaceDir, '--extensions-dir', extDir, '--user-data-dir', userDataDir],
        cleanup: () => fs.rmSync(workspaceDir, { recursive: true, force: true }),
    };
}

async function runOnce(locale: string) {
    const { args, cleanup } = launchArgsFor(locale);
    try {
        await runTests({
            vscodeExecutablePath: VSCODE,
            extensionDevelopmentPath: path.resolve(__dirname, '../..'),
            extensionTestsPath: path.resolve(__dirname, process.env.SVGA_VISUAL ? 'visual.js' : 'suite.js'),
            extensionTestsEnv: { SVGA_VISUAL_URL: process.env.SVGA_VISUAL_URL, SVGA_EXPECT_LOCALE: locale },
            launchArgs: [...args, '--skip-welcome', '--locale', locale],
        });
    } finally {
        cleanup();
    }
}

async function main() {
    // 可视化目检只跑一次；集成测试中英文各跑一遍
    for (const locale of process.env.SVGA_VISUAL ? [process.env.SVGA_LOCALE ?? 'en'] : ['en', 'zh-cn']) {
        await runOnce(locale);
    }
}

main().catch(e => {
    console.error(e);
    process.exit(1);
});
