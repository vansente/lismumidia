/**
 * lismumidia 托盘 / 窗口图标生成器（UPGRADE5 REQ-2）。
 *
 * 零第三方依赖：仅用 Node 内置 node:zlib 生成 PNG 帧，手写 ICO 容器。
 * 一次性离线执行（node build/generate-icon.mjs），产出 build/icon.ico 作为资源提交；
 * 运行时不执行本脚本，只需 existsSync + nativeImage.createFromPath。
 */
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZES = [16, 24, 32, 48, 64, 128, 256];
const OUTPUT = join(dirname(fileURLToPath(import.meta.url)), 'icon.ico');

/** CRC32 查表（PNG chunk 校验） */
const CRC_TABLE = new Uint32Array(256);
for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  CRC_TABLE[index] = value >>> 0;
}

/** 计算 Uint8Array 的 CRC32 */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (let index = 0; index < bytes.length; index += 1) {
    crc = CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** 写入 4 字节大端无符号整数 */
function writeUint32BE(target, offset, value) {
  target[offset] = (value >>> 24) & 0xff;
  target[offset + 1] = (value >>> 16) & 0xff;
  target[offset + 2] = (value >>> 8) & 0xff;
  target[offset + 3] = value & 0xff;
}

/** 构造 PNG chunk：长度 + 类型 + 数据 + CRC */
function pngChunk(type, data) {
  const chunk = new Uint8Array(12 + data.length);
  writeUint32BE(chunk, 0, data.length);
  for (let index = 0; index < 4; index += 1) {
    chunk[4 + index] = type.charCodeAt(index);
  }
  chunk.set(data, 8);
  writeUint32BE(chunk, 8 + data.length, crc32(chunk.subarray(4, 8 + data.length)));
  return chunk;
}

/** 圆角矩形内部判定（含抗锯齿边缘的近似） */
function insideRoundedRect(x, y, size, radius) {
  const left = radius;
  const right = size - radius;
  const top = radius;
  const bottom = size - radius;
  if (x >= left && x <= right && y >= top && y <= bottom) {
    return true;
  }
  const cx = x < left ? left : x > right ? right : x;
  const cy = y < top ? top : y > bottom ? bottom : y;
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius;
}

/** 白色音符判定：椭圆符头 + 竖杆 + 旗帜 */
function insideNote(x, y, size) {
  const headX = size * 0.36;
  const headY = size * 0.70;
  const headRx = size * 0.145;
  const headRy = size * 0.105;
  const head = ((x - headX) / headRx) ** 2 + ((y - headY) / headRy) ** 2 <= 1;
  const stemX = size * 0.47;
  const stemWidth = Math.max(1, size * 0.055);
  const stem = x >= stemX && x <= stemX + stemWidth
    && y >= size * 0.24 && y <= headY + size * 0.02;
  const flag = x >= stemX && x <= size * 0.74
    && y >= size * 0.24 && y <= size * 0.42
    && (x - stemX) / (size * 0.27) >= (y - size * 0.24) / (size * 0.18);
  return head || stem || flag;
}

/** 绘制单个尺寸 RGBA 位图 */
function drawFrame(size) {
  const pixels = new Uint8Array(size * size * 4);
  const radius = size * 0.22;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const offset = (y * size + x) * 4;
      if (!insideRoundedRect(x + 0.5, y + 0.5, size, radius)) {
        continue;
      }
      // 淡蓝渐变背景（上浅下深），与 lightblue 主题 #5aa9e6 → #2c7ab8 呼应
      const t = size <= 1 ? 0 : y / (size - 1);
      const r = Math.round(90 + (44 - 90) * t);
      const g = Math.round(169 + (122 - 169) * t);
      const b = Math.round(230 + (184 - 230) * t);
      pixels[offset] = r;
      pixels[offset + 1] = g;
      pixels[offset + 2] = b;
      pixels[offset + 3] = 255;
      if (insideNote(x + 0.5, y + 0.5, size)) {
        pixels[offset] = 255;
        pixels[offset + 1] = 255;
        pixels[offset + 2] = 255;
      }
    }
  }
  return pixels;
}

/** RGBA 位图 → 单帧 PNG（IHDR + IDAT + IEND） */
function encodePng(size, pixels) {
  const signature = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdrData = new Uint8Array(13);
  writeUint32BE(ihdrData, 0, size);
  writeUint32BE(ihdrData, 4, size);
  ihdrData[8] = 8;  // bit depth
  ihdrData[9] = 6;  // color type RGBA
  ihdrData[10] = 0; // compression
  ihdrData[11] = 0; // filter
  ihdrData[12] = 0; // interlace

  // 每行前置 filter type 0（None）
  const raw = new Uint8Array((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    raw.set(pixels.subarray(y * size * 4, (y + 1) * size * 4), rowStart + 1);
  }
  const ihdr = pngChunk('IHDR', ihdrData);
  const idat = pngChunk('IDAT', deflateSync(raw, { level: 9 }));
  const iend = pngChunk('IEND', new Uint8Array(0));
  const png = new Uint8Array(signature.length + ihdr.length + idat.length + iend.length);
  let offset = 0;
  for (const part of [signature, ihdr, idat, iend]) {
    png.set(part, offset);
    offset += part.length;
  }
  return png;
}

/** 多尺寸 PNG 帧 → ICO（6 字节头 + 16 字节目录项 × N + 帧数据） */
function encodeIco(frames) {
  const headerSize = 6;
  const directorySize = frames.length * 16;
  const total = frames.reduce((sum, frame) => sum + frame.png.length, 0);
  const ico = new Uint8Array(headerSize + directorySize + total);
  ico[0] = 0;
  ico[1] = 0;
  ico[2] = 1; // type: icon
  ico[3] = 0;
  ico[4] = frames.length & 0xff;
  ico[5] = (frames.length >>> 8) & 0xff;

  let dataOffset = headerSize + directorySize;
  frames.forEach((frame, index) => {
    const entry = headerSize + index * 16;
    // ICO 中 256 以 0 表示
    ico[entry] = frame.size === 256 ? 0 : frame.size;
    ico[entry + 1] = frame.size === 256 ? 0 : frame.size;
    ico[entry + 2] = 0; // palette count
    ico[entry + 3] = 0; // reserved
    ico[entry + 4] = 1; // planes (little endian)
    ico[entry + 5] = 0;
    ico[entry + 6] = 32; // bits per pixel
    ico[entry + 7] = 0;
    ico[entry + 8] = frame.png.length & 0xff;
    ico[entry + 9] = (frame.png.length >>> 8) & 0xff;
    ico[entry + 10] = (frame.png.length >>> 16) & 0xff;
    ico[entry + 11] = (frame.png.length >>> 24) & 0xff;
    ico[entry + 12] = dataOffset & 0xff;
    ico[entry + 13] = (dataOffset >>> 8) & 0xff;
    ico[entry + 14] = (dataOffset >>> 16) & 0xff;
    ico[entry + 15] = (dataOffset >>> 24) & 0xff;
    ico.set(frame.png, dataOffset);
    dataOffset += frame.png.length;
  });
  return ico;
}

const frames = SIZES.map((size) => ({ size, png: encodePng(size, drawFrame(size)) }));
const ico = encodeIco(frames);
writeFileSync(OUTPUT, ico);
console.log(`已生成 ${OUTPUT}（${frames.length} 个尺寸，${ico.length} 字节）`);
