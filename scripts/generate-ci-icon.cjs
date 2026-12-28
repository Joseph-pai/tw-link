const fs = require("node:fs");
const zlib = require("node:zlib");

// Generates a valid 1024x1024 solid PNG for `tauri icon` in CI builds (no external deps).
const width = 1024;
const height = 1024;
const raw = Buffer.alloc(height * (1 + width * 4));
for (let y = 0; y < height; y++) {
  const rowStart = y * (1 + width * 4);
  raw[rowStart] = 0; // filter type None
  for (let x = 0; x < width; x++) {
    const i = rowStart + 1 + x * 4;
    // Simple blue-green gradient matching the TaiwanLink logo
    const t = (x + y) / (width + height);
    raw[i] = Math.round(9 * (1 - t) + 45 * t);     // R
    raw[i + 1] = Math.round(105 * (1 - t) + 164 * t); // G
    raw[i + 2] = Math.round(218 * (1 - t) + 78 * t);  // B
    raw[i + 3] = 255;                                 // A
  }
}

function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(width, 0);
ihdr.writeUInt32BE(height, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);

const outPath = process.argv[2] || "app-icon.png";
fs.writeFileSync(outPath, png);
console.log(`Generated ${width}x${height} icon at ${outPath} (${png.length} bytes)`);
