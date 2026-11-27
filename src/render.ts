import { createCanvas, loadImage, Path2D, Image, SKRSContext2D, Canvas } from '@napi-rs/canvas';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const UPNG = require('upng-js');
import { decodeSvga, Movie, Shape, Sprite, Transform, RGBA } from './svga';

export interface SvgaMeta {
    version: string;
    width: number;
    height: number;
    fps: number;
    frames: number;
    sprites: number;
    images: number;
    fileSize: number;
    previewWidth: number;
    previewHeight: number;
}

export interface RenderResult {
    png: Buffer;       // 预览图（多帧时为 APNG）
    meta: SvgaMeta;
}

/** 预览图最多输出的帧数，超出时等间隔抽帧，避免文件过大 */
const MAX_OUTPUT_FRAMES = 90;
/** 所有输出帧的总像素上限：APNG 编码需要同时持有全部帧的 RGBA，用它限制峰值内存（约 64MB） */
const MAX_TOTAL_PIXELS = 16_000_000;
const CHECKER_SIZE = 8;
/** 预览框宽度上限 = maxSize × WIDTH_RATIO */
const WIDTH_RATIO = 1.6;

export async function renderPreview(data: Uint8Array, maxSize: number): Promise<RenderResult> {
    const movie = decodeSvga(data);
    const { viewBoxWidth: vw, viewBoxHeight: vh } = movie.params;
    const fps = movie.params.fps > 0 ? movie.params.fps : 20;
    const totalFrames = Math.max(1, movie.params.frames);
    // 缩放到 maxSize 高 × 1.6 倍宽的框内（VS Code 悬停框最高约 250pt、最宽约 500pt）；
    // 大图缩小省体积，32px 这类小图标放大才看得清
    const scale = Math.min(maxSize / vh, (maxSize * WIDTH_RATIO) / vw);
    const w = Math.max(1, Math.round(vw * scale));
    const h = Math.max(1, Math.round(vh * scale));

    const images = await loadImages(movie);
    const shapesBySprite = movie.sprites.map(resolveKeepShapes);
    const spriteByImageKey = new Map(movie.sprites.map((s, i) => [s.imageKey, i]));

    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    const layer = createCanvas(w, h); // 处理遮罩（matte）用的离屏画布
    const checker = makeChecker(w, h);

    const maxFrames = Math.max(1, Math.min(MAX_OUTPUT_FRAMES, Math.floor(MAX_TOTAL_PIXELS / (w * h))));
    const step = Math.ceil(totalFrames / maxFrames);
    const frames: ArrayBuffer[] = [];
    const delays: number[] = [];
    for (let f = 0; f < totalFrames; f += step) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(checker, 0, 0);
        movie.sprites.forEach((sprite, i) => {
            if (sprite.imageKey.endsWith('.matte')) {
                return; // 遮罩本身不绘制，只作用于引用它的图层
            }
            const matteIndex = sprite.matteKey ? spriteByImageKey.get(sprite.matteKey) : undefined;
            if (matteIndex === undefined) {
                drawSprite(ctx, scale, sprite, shapesBySprite[i], f, images);
                return;
            }
            const matte = movie.sprites[matteIndex];
            if (!(matte.frames[f]?.alpha > 0)) {
                return; // 遮罩当前帧不可见 → 被遮罩的内容也不可见
            }
            const lctx = layer.getContext('2d');
            lctx.setTransform(1, 0, 0, 1, 0, 0);
            lctx.globalCompositeOperation = 'source-over';
            lctx.clearRect(0, 0, w, h);
            drawSprite(lctx, scale, sprite, shapesBySprite[i], f, images);
            lctx.globalCompositeOperation = 'destination-in';
            drawSprite(lctx, scale, matte, shapesBySprite[matteIndex], f, images);
            lctx.globalCompositeOperation = 'source-over';
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.drawImage(layer, 0, 0);
        });
        const rgba = ctx.getImageData(0, 0, w, h).data;
        frames.push(rgba.buffer.slice(rgba.byteOffset, rgba.byteOffset + rgba.byteLength) as ArrayBuffer);
        delays.push(Math.round((Math.min(step, totalFrames - f) * 1000) / fps));
    }

    const png = Buffer.from(UPNG.encode(frames, w, h, 256, frames.length > 1 ? delays : undefined));
    return {
        png,
        meta: {
            version: movie.version,
            width: vw,
            height: vh,
            fps,
            frames: totalFrames,
            sprites: movie.sprites.length,
            images: images.size,
            fileSize: data.byteLength,
            previewWidth: w,
            previewHeight: h,
        },
    };
}

async function loadImages(movie: Movie): Promise<Map<string, Image>> {
    const result = new Map<string, Image>();
    for (const [key, bytes] of Object.entries(movie.images ?? {})) {
        try {
            result.set(key, await loadImage(Buffer.from(bytes)));
        } catch {
            // images 里也可能放着音频等非图片数据，跳过
        }
    }
    return result;
}

/** 展开 KEEP 类型：沿用上一帧的 shapes */
function resolveKeepShapes(sprite: Sprite): Shape[][] {
    let last: Shape[] = [];
    return sprite.frames.map(frame => {
        const shapes = frame.shapes ?? [];
        if (shapes.length > 0 && shapes[0].type === 'KEEP') {
            return last;
        }
        last = shapes;
        return shapes;
    });
}

function drawSprite(
    ctx: SKRSContext2D, scale: number, sprite: Sprite, shapesByFrame: Shape[][],
    frameIndex: number, images: Map<string, Image>,
): void {
    const frame = sprite.frames[frameIndex];
    if (!frame || frame.alpha <= 0) {
        return;
    }
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.globalAlpha = Math.min(1, frame.alpha);
    applyTransform(ctx, frame.transform);
    if (frame.clipPath) {
        ctx.clip(new Path2D(frame.clipPath));
    }
    // 位图遮罩的 imageKey 是 "xxx.matte"，图片表里的 key 是 "xxx"
    const img = images.get(sprite.imageKey) ?? images.get(sprite.imageKey.replace(/\.matte$/, ''));
    if (img && frame.layout && frame.layout.width > 0 && frame.layout.height > 0) {
        ctx.drawImage(img, 0, 0, frame.layout.width, frame.layout.height);
    }
    for (const shape of shapesByFrame[frameIndex] ?? []) {
        drawShape(ctx, shape);
    }
    ctx.restore();
}

function drawShape(ctx: SKRSContext2D, shape: Shape): void {
    const path = new Path2D();
    if (shape.type === 'SHAPE' && shape.shape?.d) {
        path.addPath(new Path2D(shape.shape.d));
    } else if (shape.type === 'RECT' && shape.rect) {
        const { x, y, width, height, cornerRadius } = shape.rect;
        const r = Math.max(0, Math.min(cornerRadius, width / 2, height / 2));
        path.moveTo(x + r, y);
        path.arcTo(x + width, y, x + width, y + height, r);
        path.arcTo(x + width, y + height, x, y + height, r);
        path.arcTo(x, y + height, x, y, r);
        path.arcTo(x, y, x + width, y, r);
        path.closePath();
    } else if (shape.type === 'ELLIPSE' && shape.ellipse) {
        const { x, y, radiusX, radiusY } = shape.ellipse;
        path.ellipse(x, y, Math.abs(radiusX), Math.abs(radiusY), 0, 0, Math.PI * 2);
    } else {
        return;
    }
    const style = shape.styles;
    ctx.save();
    applyTransform(ctx, shape.transform);
    if (style?.fill && style.fill.a > 0) {
        ctx.fillStyle = rgba(style.fill);
        ctx.fill(path);
    }
    if (style?.stroke && style.stroke.a > 0 && style.strokeWidth > 0) {
        ctx.strokeStyle = rgba(style.stroke);
        ctx.lineWidth = style.strokeWidth;
        ctx.lineCap = (style.lineCap.replace('LineCap_', '').toLowerCase() || 'butt') as CanvasLineCap;
        ctx.lineJoin = (style.lineJoin.replace('LineJoin_', '').toLowerCase() || 'miter') as CanvasLineJoin;
        if (style.miterLimit > 0) {
            ctx.miterLimit = style.miterLimit;
        }
        if (style.lineDashI > 0 || style.lineDashII > 0) {
            ctx.setLineDash([style.lineDashI, Math.max(style.lineDashII, 0.1)]);
            ctx.lineDashOffset = style.lineDashIII;
        }
        ctx.stroke(path);
    }
    ctx.restore();
}

function applyTransform(ctx: SKRSContext2D, t?: Transform): void {
    if (t) {
        ctx.transform(t.a, t.b, t.c, t.d, t.tx, t.ty);
    }
}

function rgba(c: RGBA): string {
    const to255 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 255);
    return `rgba(${to255(c.r)},${to255(c.g)},${to255(c.b)},${Math.max(0, Math.min(1, c.a))})`;
}

/** 棋盘格背景：深浅主题下都能看清透明区域和白色元素 */
function makeChecker(w: number, h: number): Canvas {
    const canvas = createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#f2f2f2';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d6d6d6';
    for (let y = 0; y < h; y += CHECKER_SIZE) {
        for (let x = (y / CHECKER_SIZE) % 2 === 0 ? 0 : CHECKER_SIZE; x < w; x += CHECKER_SIZE * 2) {
            ctx.fillRect(x, y, CHECKER_SIZE, CHECKER_SIZE);
        }
    }
    return canvas;
}
