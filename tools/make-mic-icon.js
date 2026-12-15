/**
 * 生成 tabBar 的「快记」图标：对话气泡 + 三条声波
 * 运行：node tools/make-mic-icon.js
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 96;      // 输出尺寸
const BASE = 96;      // 几何坐标系基准，改 SIZE 不影响形状比例
const SS = 4;

function crc32(buf) {
    const table = [];
    for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) {
            c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        }
        table[n] = c >>> 0;
    }
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) {
        crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body), 0);
    return Buffer.concat([len, body, crc]);
}

function writePng(filePath, rgba) {
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(SIZE, 0);
    ihdr.writeUInt32BE(SIZE, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const stride = SIZE * 4 + 1;
    const raw = Buffer.alloc(stride * SIZE);
    for (let y = 0; y < SIZE; y += 1) {
        raw[y * stride] = 0;
        rgba.copy(raw, y * stride + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
    }

    const idat = zlib.deflateSync(raw, { level: 9 });
    fs.writeFileSync(
        filePath,
        Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
    );
}

// —— 几何：气泡外圈 / 内圈 / 尾部 / 三条声波 ——
const BUBBLE = { cx: 49, cy: 41, rxOuter: 28, ryOuter: 24, rxInner: 24, ryInner: 20 };
const TAIL = [
    { x: 30, y: 59 },
    { x: 24, y: 69 },
    { x: 38, y: 63 },
];
const BARS = [
    { x1: 36, x2: 41, y1: 35.5, y2: 46.5, r: 2.5 },
    { x1: 46.5, x2: 51.5, y1: 31.5, y2: 50.5, r: 2.5 },
    { x1: 57, x2: 62, y1: 35, y2: 47, r: 2.5 },
];

function inEllipse(px, py, cx, cy, rx, ry) {
    const dx = (px - cx) / rx;
    const dy = (py - cy) / ry;
    return dx * dx + dy * dy <= 1;
}

function inBubbleRing(px, py) {
    if (!inEllipse(px, py, BUBBLE.cx, BUBBLE.cy, BUBBLE.rxOuter, BUBBLE.ryOuter)) {
        return false;
    }
    return !inEllipse(px, py, BUBBLE.cx, BUBBLE.cy, BUBBLE.rxInner, BUBBLE.ryInner);
}

function sign(px, py, a, b) {
    return (px - b.x) * (a.y - b.y) - (a.x - b.x) * (py - b.y);
}

function inTriangle(px, py, pts) {
    const d1 = sign(px, py, pts[0], pts[1]);
    const d2 = sign(px, py, pts[1], pts[2]);
    const d3 = sign(px, py, pts[2], pts[0]);
    const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
    const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
    return !(hasNeg && hasPos);
}

function inRoundedRect(px, py, box) {
    if (px < box.x1 || px > box.x2 || py < box.y1 || py > box.y2) {
        return false;
    }
    const r = box.r || 0;
    if (r <= 0) {
        return true;
    }
    const cx = Math.min(Math.max(px, box.x1 + r), box.x2 - r);
    const cy = Math.min(Math.max(py, box.y1 + r), box.y2 - r);
    const dx = px - cx;
    const dy = py - cy;
    return dx * dx + dy * dy <= r * r;
}

function shape(px, py) {
    if (inBubbleRing(px, py) || inTriangle(px, py, TAIL)) {
        return true;
    }
    for (let i = 0; i < BARS.length; i += 1) {
        if (inRoundedRect(px, py, BARS[i])) {
            return true;
        }
    }
    return false;
}

function coverage(sx, sy) {
    const k = BASE / SIZE;
    let hit = 0;
    for (let i = 0; i < SS; i += 1) {
        for (let j = 0; j < SS; j += 1) {
            if (shape((sx + (i + 0.5) / SS) * k, (sy + (j + 0.5) / SS) * k)) {
                hit += 1;
            }
        }
    }
    return hit / (SS * SS);
}

function render(hex) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    const out = Buffer.alloc(SIZE * SIZE * 4, 0);

    for (let y = 0; y < SIZE; y += 1) {
        for (let x = 0; x < SIZE; x += 1) {
            const a = coverage(x, y);
            if (a <= 0) {
                continue;
            }
            const idx = (y * SIZE + x) * 4;
            out[idx] = r;
            out[idx + 1] = g;
            out[idx + 2] = b;
            out[idx + 3] = Math.round(a * 255);
        }
    }
    return out;
}

const dir = path.join(__dirname, '..', 'ledger-miniprogram', 'assets', 'tab');
fs.mkdirSync(dir, { recursive: true });
writePng(path.join(dir, 'voice.png'), render('#a09a90'));
writePng(path.join(dir, 'voice-on.png'), render('#d85a30'));
console.log('已生成 voice.png / voice-on.png（96×96，气泡+声波）');
