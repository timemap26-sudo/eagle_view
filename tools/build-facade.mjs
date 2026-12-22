// 產生 assets/facade.png：4×4 格窗戶，貼在房子外牆上重複使用
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const SIZE = 128;
const CELL = SIZE / 4;
const raw = Buffer.alloc(SIZE * (SIZE * 3 + 1));
for (let y = 0; y < SIZE; y++)
  for (let x = 0; x < SIZE; x++) {
    const u = x % CELL;
    const v = y % CELL;
    const n = Math.sin(Math.floor(x / CELL) * 12.9 + Math.floor(y / CELL) * 78.2) * 43758.5;
    const tone = (n - Math.floor(n)) * 45;
    let c = [255, 255, 255];
    if (v >= 30) c = [205, 205, 205]; // 樓板線
    else if (u >= 6 && u < 26 && v >= 7 && v < 23) c = u === 15 || u === 16 ? [200, 200, 200] : [82 + tone, 100 + tone, 118 + tone];
    raw.set(c, y * (SIZE * 3 + 1) + 1 + x * 3);
  }

const chunk = (type, data) => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(SIZE, 0);
head.writeUInt32BE(SIZE, 4);
head.set([8, 2, 0, 0, 0], 8);
writeFileSync(new URL('../assets/facade.png', import.meta.url), Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
]));
