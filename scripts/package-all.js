// 为每个市场平台打一个 .vsix：node scripts/package-all.js [target ...]
// 渲染依赖 @napi-rs/canvas 的原生二进制，每个平台要装对应的包，所以在 build/<target> 里
// 用 `npm ci --os --cpu --libc` 单独装生产依赖，再 `vsce package --target`。
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = {
    'darwin-arm64': { os: 'darwin', cpu: 'arm64' },
    'darwin-x64': { os: 'darwin', cpu: 'x64' },
    'win32-x64': { os: 'win32', cpu: 'x64' },
    'win32-arm64': { os: 'win32', cpu: 'arm64' },
    'linux-x64': { os: 'linux', cpu: 'x64', libc: 'glibc' },
    'linux-arm64': { os: 'linux', cpu: 'arm64', libc: 'glibc' },
    'linux-armhf': { os: 'linux', cpu: 'arm', libc: 'glibc' },
    'alpine-x64': { os: 'linux', cpu: 'x64', libc: 'musl' },
    'alpine-arm64': { os: 'linux', cpu: 'arm64', libc: 'musl' },
};
const COPY = ['out', 'images', 'l10n', 'package-lock.json', 'package.nls.json', 'package.nls.zh-cn.json',
    'README.md', 'README.zh-CN.md', 'CHANGELOG.md', 'LICENSE', '.vscodeignore'];

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });

const targets = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(TARGETS);
run('npx', ['tsc', '-p', '.'], ROOT);
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const dist = path.join(ROOT, 'dist');
fs.mkdirSync(dist, { recursive: true });

for (const target of targets) {
    const t = TARGETS[target];
    if (!t) {
        throw new Error(`unknown target ${target}`);
    }
    const dir = path.join(ROOT, 'build', target);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const f of COPY) {
        fs.cpSync(path.join(ROOT, f), path.join(dir, f), { recursive: true });
    }
    fs.rmSync(path.join(dir, 'out', 'test'), { recursive: true, force: true });
    // 已经编译过了，去掉 prepublish（build 目录里没有 typescript）
    const { 'vscode:prepublish': _, ...scripts } = pkg.scripts;
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ ...pkg, scripts }, null, 2));

    const npmArgs = ['ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', `--os=${t.os}`, `--cpu=${t.cpu}`];
    if (t.libc) {
        npmArgs.push(`--libc=${t.libc}`);
    }
    run('npm', npmArgs, dir);
    const natives = fs.readdirSync(path.join(dir, 'node_modules', '@napi-rs')).filter(n => n.startsWith('canvas-'));
    console.log(`[${target}] native packages: ${natives.join(', ')}`);
    if (natives.length !== 1) {
        throw new Error(`[${target}] expected exactly one native package`);
    }
    const out = path.join(dist, `${pkg.name}-${target}-${pkg.version}.vsix`);
    run(path.join(ROOT, 'node_modules', '.bin', 'vsce'), ['package', '--target', target, '-o', out], dir);
}
