// Genera le icone PNG della web app (nessuna dipendenza esterna).
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(size, pixelAt) {
  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y += 1) {
    raw[y * stride] = 0;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b] = pixelAt(x, y);
      const offset = y * stride + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const BACKGROUND = [31, 61, 51];
const GLYPH = [233, 200, 147];

function inTriangle(px, py, a, b, c) {
  const sign = (p1, p2, p3) => (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const d1 = sign({ x: px, y: py }, a, b);
  const d2 = sign({ x: px, y: py }, b, c);
  const d3 = sign({ x: px, y: py }, c, a);
  const hasNegative = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPositive = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNegative && hasPositive);
}

function isGlyph(x, y) {
  if (inTriangle(x, y, { x: 0.5, y: 0.235 }, { x: 0.175, y: 0.405 }, { x: 0.825, y: 0.405 })) return true;
  if (x >= 0.175 && x <= 0.825 && y >= 0.405 && y <= 0.462) return true;
  if (y >= 0.49 && y <= 0.725) {
    if ((x >= 0.235 && x <= 0.305) || (x >= 0.465 && x <= 0.535) || (x >= 0.695 && x <= 0.765)) {
      return true;
    }
  }
  if (x >= 0.155 && x <= 0.845 && y >= 0.725 && y <= 0.79) return true;
  return false;
}

function makeIcon(size) {
  const samples = 3;
  return encodePng(size, (x, y) => {
    let glyphHits = 0;
    for (let sy = 0; sy < samples; sy += 1) {
      for (let sx = 0; sx < samples; sx += 1) {
        const ux = (x + (sx + 0.5) / samples) / size;
        const uy = (y + (sy + 0.5) / samples) / size;
        if (isGlyph(ux, uy)) glyphHits += 1;
      }
    }
    const total = samples * samples;
    if (glyphHits === 0) return BACKGROUND;
    const mix = glyphHits / total;
    return [0, 1, 2].map((i) => Math.round(BACKGROUND[i] + (GLYPH[i] - BACKGROUND[i]) * mix));
  });
}

mkdirSync(OUT_DIR, { recursive: true });
for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['icon-maskable-512.png', 512],
]) {
  writeFileSync(join(OUT_DIR, name), makeIcon(size));
  console.log(`scritto public/icons/${name}`);
}
