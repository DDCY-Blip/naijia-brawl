// 生成 256×256 应用图标（build/icon.png 与 build/icon.ico：PNG 内嵌式 ICO）
const fs = require('fs'), zlib = require('zlib'), path = require('path');
function decode(buf) {
  let p = 8, W = 0, H = 0, ct = 6; const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('ascii', p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { W = d.readUInt32BE(0); H = d.readUInt32BE(4); ct = d[9]; }
    else if (type === 'IDAT') idat.push(d);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, raw = zlib.inflateSync(Buffer.concat(idat)), stride = W * bpp, out = Buffer.alloc(W * H * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < H; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0; let v = line[i];
      if (f === 1) v = (v + a) & 255; else if (f === 2) v = (v + b) & 255; else if (f === 3) v = (v + ((a + b) >> 1)) & 255;
      else if (f === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); v = (v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255; }
      line[i] = v;
    }
    for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; if (bpp === 4) { out[o] = line[x * 4]; out[o + 1] = line[x * 4 + 1]; out[o + 2] = line[x * 4 + 2]; out[o + 3] = line[x * 4 + 3]; } else { out[o] = line[x * 3]; out[o + 1] = line[x * 3 + 1]; out[o + 2] = line[x * 3 + 2]; out[o + 3] = 255; } }
    prev = line;
  }
  return { w: W, h: H, data: out };
}
const crcT = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function encode(img) {
  const { w: W, h: H, data } = img, stride = W * 4, raw = Buffer.alloc((stride + 1) * H);
  for (let y = 0; y < H; y++) { raw[y * (stride + 1)] = 0; data.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const S = 256;
const canvas = Buffer.alloc(S * S * 4);
// 背景：奶油粉黄渐变 + 圆角高光
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const u = x / (S - 1), v = y / (S - 1);
  const r = Math.round(255 - 8 * v), g = Math.round(224 - 59 * u * 0.55 + 18 * (1 - v)), b = Math.round(166 + 70 * (1 - v) * (0.4 + 0.6 * u));
  const dx = x - 128, dy = y - 96, d = Math.sqrt(dx * dx + dy * dy) / 190;
  const glow = Math.max(0, 1 - d) * 0.35;
  const o = (y * S + x) * 4;
  canvas[o] = Math.min(255, Math.round(r + 255 * glow)); canvas[o + 1] = Math.min(255, Math.round(g + 255 * glow)); canvas[o + 2] = Math.min(255, Math.round(b + 220 * glow)); canvas[o + 3] = 255;
}
// 叠奶蛋精灵（等比缩放，底部居中，bilinear + alpha）
const sp = decode(fs.readFileSync(path.join(__dirname, '..', 'game', 'assets', 'sprites', 'dan', 'idle_1.png')));
const targetH = 226, sc = targetH / sp.h, dw = sp.w * sc;
const ox = (S - dw) / 2, oy = S - targetH - 4;
function sample(im, fx, fy) {
  const x0 = Math.max(0, Math.min(im.w - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(im.h - 1, Math.floor(fy)));
  const x1 = Math.min(im.w - 1, x0 + 1), y1 = Math.min(im.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
  const c = (x, y, k) => im.data[(y * im.w + x) * 4 + k];
  return [0, 1, 2, 3].map(k => (c(x0, y0, k) * (1 - tx) + c(x1, y0, k) * tx) * (1 - ty) + (c(x0, y1, k) * (1 - tx) + c(x1, y1, k) * tx) * ty);
}
for (let y = 0; y < targetH; y++) for (let x = 0; x < Math.ceil(dw); x++) {
  const dx = Math.floor(ox + x), dy = Math.floor(oy + y); if (dx < 0 || dx >= S || dy < 0 || dy >= S) continue;
  const c = sample(sp, x / sc, y / sc), a = c[3] / 255; if (a <= 0.01) continue;
  const o = (dy * S + dx) * 4;
  // 轻微投影
  canvas[o] = Math.round(c[0] * a + canvas[o] * (1 - a)); canvas[o + 1] = Math.round(c[1] * a + canvas[o + 1] * (1 - a)); canvas[o + 2] = Math.round(c[2] * a + canvas[o + 2] * (1 - a));
}
// 左上角「奶」字小徽章
const FONT = { '奶': ['11111', '00001', '11111', '00100', '11111'] };
// 手绘简化：用 5x5 点阵在左上画不出中文字形，这里改为 3 颗小气泡装饰
for (const [bx, by, br] of [[44, 44, 13], [76, 28, 7], [30, 76, 6]]) {
  for (let y = -br; y <= br; y++) for (let x = -br; x <= br; x++) {
    const d = Math.sqrt(x * x + y * y); if (d > br) continue;
    const px = bx + x, py = by + y; const o = (py * S + px) * 4;
    const a = Math.max(0, Math.min(1, br - d + 0.5)) * 0.85;
    canvas[o] = Math.round(255 * a + canvas[o] * (1 - a)); canvas[o + 1] = Math.round(255 * a + canvas[o + 1] * (1 - a)); canvas[o + 2] = Math.round(255 * a + canvas[o + 2] * (1 - a));
  }
}
const png = encode({ w: S, h: S, data: canvas });
fs.writeFileSync(path.join(__dirname, 'icon.png'), png);
const ico = Buffer.alloc(22 + png.length);
ico.writeUInt16LE(0, 0); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4);
ico[6] = 0; ico[7] = 0; ico[8] = 0; ico[9] = 0; ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12);
ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18); png.copy(ico, 22);
fs.writeFileSync(path.join(__dirname, 'icon.ico'), ico);
console.log('icon ok', png.length, ico.length);
