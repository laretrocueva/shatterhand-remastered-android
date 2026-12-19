const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Minimal pure-Node PNG encoder for sleek cyber-glass Shatterhand launcher icons
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function createIconPng(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2, cy = size / 2;
  const rOuter = size * 0.46;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const dx = x - cx, dy = y - cy;
      const dist = Math.hypot(dx, dy);
      const nx = dx / rOuter, ny = dy / rOuter;

      // Dark midnight cyber gradient background with rounded square mask
      const corner = Math.max(Math.abs(nx), Math.abs(ny));
      let r = 8, g = 13, b = 26, a = 255;

      if (corner > 0.96) {
        a = 0;
      } else {
        // Subtle cyan/pink radial glow
        const g1 = Math.max(0, 1 - Math.hypot(nx + 0.35, ny + 0.35) * 0.95);
        const g2 = Math.max(0, 1 - Math.hypot(nx - 0.4, ny - 0.4) * 0.95);
        r = Math.min(255, Math.round(10 + g2 * 220 + g1 * 10));
        g = Math.min(255, Math.round(16 + g1 * 210 + g2 * 30));
        b = Math.min(255, Math.round(36 + g1 * 235 + g2 * 90));

        // Crisp neon border ring
        if (corner > 0.87) {
          r = 0; g = 229; b = 255;
        }

        // Bold stylized "S" emblem in center (cybernetic Shatterhand mark)
        const inS =
          (ny > -0.52 && ny < -0.30 && nx > -0.38 && nx < 0.38) || // top bar
          (ny > -0.30 && ny < 0.04  && nx > -0.38 && nx < -0.14) || // upper-left
          (ny > -0.10 && ny < 0.12  && nx > -0.38 && nx < 0.38) || // mid bar
          (ny > 0.04  && ny < 0.34  && nx > 0.14  && nx < 0.38) || // lower-right
          (ny > 0.30  && ny < 0.52  && nx > -0.38 && nx < 0.38);   // bottom bar

        if (inS) {
          r = 245; g = 252; b = 255;
        }
      }

      const p = rowStart + 1 + x * 4;
      raw[p] = r; raw[p + 1] = g; raw[p + 2] = b; raw[p + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(raw)),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

const resRoot = 'C:/Users/ThinkPad/.gemini/antigravity/scratch/shatterhand-remastered-apk/android/res';
const densities = [
  ['mipmap-hdpi', 72],
  ['mipmap-xhdpi', 96],
  ['mipmap-xxhdpi', 144],
  ['mipmap-xxxhdpi', 192]
];

for (const [dir, sz] of densities) {
  const outDir = path.join(resRoot, dir);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'ic_launcher.png'), createIconPng(sz));
}
console.log('Generated launcher icons for hdpi, xhdpi, xxhdpi, xxxhdpi.');
