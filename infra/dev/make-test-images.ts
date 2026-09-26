// Генерирует тестовые оригиналы для dev-imgproxy в infra/dev/images/test/ (без скачивания).
// Запуск из корня: node infra/dev/make-test-images.ts
// Рисунок — градиент, сетка через 100 px и круг в центре: по ним видно кадрирование пресетов.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const outDir = join(dirname(fileURLToPath(import.meta.url)), 'images', 'test');

const images = [
  // Фото товара 4:5 — крупнее самого большого пресета (gallery@3x 1086×1596 по ширине).
  { name: 'product.png', width: 1200, height: 1500 },
  // Аватар поставщика с пропорцией 47×68, как на 9317 (supplier-hero: h 68, ширина по фото).
  { name: 'supplier.png', width: 470, height: 680 },
];

function chunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function pixel(x: number, y: number, width: number, height: number): [number, number, number] {
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 4;
  if (x % 100 < 3 || y % 100 < 3) return [30, 30, 30];
  if ((x - cx) ** 2 + (y - cy) ** 2 < radius ** 2) return [255, 255, 255];
  return [Math.round((x / width) * 255), Math.round((y / height) * 255), 160];
}

function png(width: number, height: number): Buffer {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    // Фильтр Sub: градиент сжимается в разы лучше, чем без фильтра.
    raw[row] = 1;
    let [pr, pg, pb] = [0, 0, 0];
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y, width, height);
      const i = row + 1 + x * 3;
      raw[i] = (r - pr + 256) & 0xff;
      raw[i + 1] = (g - pg + 256) & 0xff;
      raw[i + 2] = (b - pb + 256) & 0xff;
      [pr, pg, pb] = [r, g, b];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // бит на канал
  ihdr[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(outDir, { recursive: true });
for (const { name, width, height } of images) {
  const file = join(outDir, name);
  const data = png(width, height);
  writeFileSync(file, data);
  console.log(`${file} ${width}×${height} ${(data.length / 1024).toFixed(1)} КБ`);
}
