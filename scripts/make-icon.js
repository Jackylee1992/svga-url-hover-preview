// 生成市场图标：node scripts/make-icon.js → images/icon.png（256×256）
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');

const S = 256;
const canvas = createCanvas(S, S);
const ctx = canvas.getContext('2d');

function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
}

// 背景：圆角方块 + 紫蓝渐变
const bg = ctx.createLinearGradient(0, 0, S, S);
bg.addColorStop(0, '#7B5CFF');
bg.addColorStop(1, '#2E8BFF');
roundRect(8, 8, S - 16, S - 16, 52);
ctx.fillStyle = bg;
ctx.fill();

// 三张叠起来的帧卡片，表示"逐帧动画"
const cards = [
    { x: 74, y: 52, a: 0.28 },
    { x: 62, y: 64, a: 0.5 },
];
for (const c of cards) {
    roundRect(c.x, c.y, 132, 104, 16);
    ctx.fillStyle = `rgba(255,255,255,${c.a})`;
    ctx.fill();
}
roundRect(50, 76, 132, 104, 16);
ctx.fillStyle = '#FFFFFF';
ctx.fill();

// 前景卡片上的播放三角
ctx.beginPath();
ctx.moveTo(101, 104);
ctx.lineTo(101, 152);
ctx.lineTo(141, 128);
ctx.closePath();
const play = ctx.createLinearGradient(101, 104, 141, 152);
play.addColorStop(0, '#7B5CFF');
play.addColorStop(1, '#2E8BFF');
ctx.fillStyle = play;
ctx.fill();

// 右下角鼠标指针，表示"悬停预览"
ctx.save();
ctx.translate(160, 150);
ctx.rotate(-0.12);
ctx.beginPath();
ctx.moveTo(0, 0);
ctx.lineTo(0, 62);
ctx.lineTo(15, 48);
ctx.lineTo(26, 72);
ctx.lineTo(37, 67);
ctx.lineTo(26, 44);
ctx.lineTo(46, 43);
ctx.closePath();
ctx.lineJoin = 'round';
ctx.lineWidth = 8;
ctx.strokeStyle = '#1B1F3B';
ctx.stroke();
ctx.fillStyle = '#FFFFFF';
ctx.fill();
ctx.restore();

const out = path.join(__dirname, '..', 'images', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, canvas.toBuffer('image/png'));
console.log(out);
