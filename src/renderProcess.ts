// 独立子进程里渲染：渲染耗 CPU 且依赖原生模块，放在子进程里既不卡扩展宿主，
// 万一原生代码崩溃也只会挂掉这个子进程。
import * as fs from 'fs';
import { renderPreview } from './render';

export interface RenderJob { id: number; svgaPath: string; pngPath: string; maxSize: number }

process.on('message', async (job: RenderJob) => {
    try {
        const { png, meta } = await renderPreview(fs.readFileSync(job.svgaPath), job.maxSize);
        const tmp = `${job.pngPath}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, png);
        fs.renameSync(tmp, job.pngPath);
        process.send!({ id: job.id, meta });
    } catch (e) {
        process.send!({ id: job.id, error: (e as Error).message || String(e) });
    }
});
