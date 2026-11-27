// 离线渲染检查：node out/test/renderSamples.js <输出目录> <a.svga> [b.svga ...]
// 输出 APNG 预览图，以及首帧/中间帧/末帧的静态 PNG，便于人工核对渲染结果
import * as fs from 'fs';
import * as path from 'path';
import { renderPreview } from '../render';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const UPNG = require('upng-js');

async function main() {
    const [outDir, ...files] = process.argv.slice(2);
    fs.mkdirSync(outDir, { recursive: true });
    for (const file of files) {
        const name = path.basename(file, '.svga');
        const t0 = Date.now();
        try {
            const { png, meta } = await renderPreview(fs.readFileSync(file), 240);
            const ms = Date.now() - t0;
            fs.writeFileSync(path.join(outDir, `${name}.png`), png);
            const decoded = UPNG.decode(png);
            const rgba: ArrayBuffer[] = UPNG.toRGBA8(decoded);
            const picks = [...new Set([0, Math.floor(rgba.length / 2), rgba.length - 1])];
            for (const i of picks) {
                fs.writeFileSync(path.join(outDir, `${name}_f${i}.png`),
                    Buffer.from(UPNG.encode([rgba[i]], decoded.width, decoded.height, 0)));
            }
            console.log(`${name}: ${ms}ms, apng ${(png.length / 1024).toFixed(1)}KB, `
                + `${rgba.length} 帧输出, meta=${JSON.stringify(meta)}`);
        } catch (e) {
            console.log(`${name}: 失败 ${(e as Error).message}`);
        }
    }
}

main();
