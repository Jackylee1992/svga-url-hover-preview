import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { fork, ChildProcess } from 'child_process';
import type { SvgaMeta } from './render';
import type { RenderJob } from './renderProcess';

export interface Preview { pngPath: string; meta: SvgaMeta }

/** 渲染逻辑变化时 +1，让旧预览图失效（原始 .svga 不受影响） */
const RENDER_VERSION = 4;
const DOWNLOAD_TIMEOUT_MS = 20_000;
const MAX_FILE_BYTES = 30 * 1024 * 1024;
/** 渲染子进程空闲多久后退出，把渲染占用的内存全部还给系统 */
const RENDERER_IDLE_MS = 30_000;
/** 单次渲染超时，防止异常文件卡死子进程 */
const RENDER_TIMEOUT_MS = 30_000;

/**
 * 两级缓存，目录结构：
 *   <hash>.svga              原始文件，按 URL 缓存，只下载一次（本地文件不复制进缓存目录）
 *   <hash>@<size>.r<N>.png   渲染好的预览图（APNG）
 *   <hash>@<size>.r<N>.json  元信息
 * 内存里只保存进行中的请求（同一 URL 或同一版本本地文件的并发请求合并），完成后即释放；SVGA 数据不常驻。
 */
export class SvgaPreviewCache {
    private readonly pending = new Map<string, Promise<Preview>>();
    private readonly renderer: Renderer;

    constructor(private readonly dir: string, workerScript: string, idleMs = RENDERER_IDLE_MS) {
        this.renderer = new Renderer(workerScript, idleMs);
    }

    get cacheDir(): string {
        return this.dir;
    }

    get(url: string, maxSize: number): Promise<Preview> {
        const key = `${url}|${maxSize}`;
        let task = this.pending.get(key);
        if (!task) {
            task = this.load(url, maxSize).finally(() => this.pending.delete(key));
            this.pending.set(key, task);
        }
        return task;
    }

    /** 预览本地 .svga 文件：不复制到缓存目录，按 路径 + mtime + size 缓存渲染结果 */
    getLocal(filePath: string, maxSize: number): Promise<Preview> {
        const resolved = path.resolve(filePath);
        const stat = fs.statSync(resolved, { bigint: true });
        if (!stat.isFile()) {
            return Promise.reject(new Error('not a regular file'));
        }
        if (stat.size > BigInt(MAX_FILE_BYTES)) {
            return Promise.reject(new Error(`file larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`));
        }
        const stamp = `local:${resolved}|${stat.mtimeNs}|${stat.size}`;
        const key = `${stamp}|${maxSize}`;
        let task = this.pending.get(key);
        if (!task) {
            task = this.loadLocal(resolved, stamp, maxSize).finally(() => this.pending.delete(key));
            this.pending.set(key, task);
        }
        return task;
    }

    /** 清空缓存，返回释放的字节数 */
    clear(): number {
        let freed = 0;
        if (!fs.existsSync(this.dir)) {
            return 0;
        }
        for (const name of fs.readdirSync(this.dir)) {
            const file = path.join(this.dir, name);
            freed += fs.statSync(file).size;
            fs.rmSync(file, { force: true });
        }
        return freed;
    }

    /** 渲染子进程的 pid，未运行时为 undefined（测试用） */
    get rendererPid(): number | undefined {
        return this.renderer.pid;
    }

    dispose(): void {
        this.renderer.dispose();
    }

    private async load(url: string, maxSize: number): Promise<Preview> {
        const hash = crypto.createHash('sha1').update(url).digest('hex');
        const base = path.join(this.dir, `${hash}@${maxSize}.r${RENDER_VERSION}`);
        const pngPath = `${base}.png`;
        const metaPath = `${base}.json`;
        if (fs.existsSync(pngPath) && fs.existsSync(metaPath)) {
            return { pngPath, meta: JSON.parse(fs.readFileSync(metaPath, 'utf8')) };
        }
        fs.mkdirSync(this.dir, { recursive: true });
        const svgaPath = path.join(this.dir, `${hash}.svga`);
        if (!fs.existsSync(svgaPath)) {
            await download(url, svgaPath);
        }
        const meta = await this.renderer.render(svgaPath, pngPath, maxSize);
        writeFileAtomic(metaPath, JSON.stringify(meta));
        return { pngPath, meta };
    }

    private async loadLocal(svgaPath: string, stamp: string, maxSize: number): Promise<Preview> {
        const hash = crypto.createHash('sha1').update(stamp).digest('hex');
        const base = path.join(this.dir, `${hash}@${maxSize}.r${RENDER_VERSION}`);
        const pngPath = `${base}.png`;
        const metaPath = `${base}.json`;
        if (fs.existsSync(pngPath) && fs.existsSync(metaPath)) {
            return { pngPath, meta: JSON.parse(fs.readFileSync(metaPath, 'utf8')) };
        }
        fs.mkdirSync(this.dir, { recursive: true });
        const meta = await this.renderer.render(svgaPath, pngPath, maxSize);
        writeFileAtomic(metaPath, JSON.stringify(meta));
        return { pngPath, meta };
    }
}

function writeFileAtomic(dest: string, data: string | Uint8Array): void {
    const tmp = `${dest}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, dest);
}

async function download(url: string, dest: string): Promise<void> {
    const res = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status}`);
    }
    const tooLarge = () => new Error(`file larger than ${MAX_FILE_BYTES / 1024 / 1024} MB`);
    if (Number(res.headers.get('content-length') ?? 0) > MAX_FILE_BYTES) {
        throw tooLarge();
    }
    // 边读边计数，超限立即中断，不会先把整个响应读进内存
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.byteLength;
        if (total > MAX_FILE_BYTES) {
            throw tooLarge();
        }
        chunks.push(chunk);
    }
    writeFileAtomic(dest, Buffer.concat(chunks));
}

interface Waiter { resolve: (m: SvgaMeta) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }

/** 按需启动渲染子进程，空闲一段时间后退出；子进程退出后下次渲染自动重启 */
class Renderer {
    private child?: ChildProcess;
    private nextId = 1;
    private idleTimer?: NodeJS.Timeout;
    private readonly waiting = new Map<number, Waiter>();

    constructor(private readonly script: string, private readonly idleMs: number) {}

    get pid(): number | undefined {
        return this.child?.pid;
    }

    render(svgaPath: string, pngPath: string, maxSize: number): Promise<SvgaMeta> {
        clearTimeout(this.idleTimer);
        const child = this.ensureChild();
        const job: RenderJob = { id: this.nextId++, svgaPath, pngPath, maxSize };
        return new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
                // 超时说明子进程卡住了，杀掉它；exit 回调会拒绝所有排队中的任务
                child.kill();
            }, RENDER_TIMEOUT_MS);
            this.waiting.set(job.id, { resolve, reject, timer });
            child.send(job);
        });
    }

    dispose(): void {
        clearTimeout(this.idleTimer);
        this.child?.kill();
        this.child = undefined;
    }

    private ensureChild(): ChildProcess {
        if (this.child) {
            return this.child;
        }
        const child = fork(this.script, [], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
        let stderr = '';
        child.stderr?.on('data', d => { stderr = (stderr + d).slice(-2000); });
        child.on('message', (msg: { id: number; meta?: SvgaMeta; error?: string }) => {
            const w = this.waiting.get(msg.id);
            if (!w) {
                return;
            }
            this.waiting.delete(msg.id);
            clearTimeout(w.timer);
            if (msg.error !== undefined) {
                w.reject(new Error(msg.error));
            } else {
                w.resolve(msg.meta!);
            }
            this.scheduleIdleExit(child);
        });
        child.on('exit', (code, signal) => {
            if (this.child === child) {
                this.child = undefined;
            }
            if (this.waiting.size > 0) {
                const reason = signal === 'SIGTERM' ? 'render timed out' : `renderer exited (${code ?? signal})`;
                const err = new Error(stderr ? `${reason}: ${stderr.trim()}` : reason);
                this.waiting.forEach(w => { clearTimeout(w.timer); w.reject(err); });
                this.waiting.clear();
            }
        });
        this.child = child;
        return child;
    }

    private scheduleIdleExit(child: ChildProcess): void {
        if (this.waiting.size > 0 || this.child !== child) {
            return;
        }
        clearTimeout(this.idleTimer);
        this.idleTimer = setTimeout(() => {
            if (this.child === child && this.waiting.size === 0) {
                child.kill();
            }
        }, this.idleMs);
        this.idleTimer.unref?.();
    }
}
