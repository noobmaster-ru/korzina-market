// Фикстуры для историй (visual/fixtures.manifest.ts) → visual/fixtures/<name>.<png|webp>:
// вырезки из sRGB-эталонов в device px @3x, без масштабирования и без потерь. Оверлеи из поля
// `erase` (бейджи, круги сердец, подписи) стираются заливкой по соседям.
//
//   pnpm --filter @tema/ui fixtures [-- <name> …]
//
// Эталонов нет — сначала `pnpm --filter @tema/ui refs`.
import { mkdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import sharp from 'sharp';
import { fixtureFileName, fixturesManifest } from '../visual/fixtures.manifest.ts';
import { cropDevice, DPR, rectToDevice } from '../visual/lib/image.ts';
import { eraseShapes } from '../visual/lib/inpaint.ts';
import { FIXTURES_DIR } from '../visual/lib/paths.ts';
import { loadRef } from '../visual/lib/refs.ts';

const names = process.argv.slice(2).filter((a) => a !== '--');
const unknown = names.filter((n) => !fixturesManifest.some((f) => f.name === n));
if (unknown.length) {
  throw new Error(`Нет фикстур ${unknown.join(', ')} в visual/fixtures.manifest.ts`);
}
const selected = names.length
  ? fixturesManifest.filter((f) => names.includes(f.name))
  : fixturesManifest;

mkdirSync(FIXTURES_DIR, { recursive: true });
const started = performance.now();
const rows = await Promise.all(
  selected.map(async (entry) => {
    const ref = await loadRef(entry.ref);
    const area = rectToDevice(entry.rect, ref.width, ref.height);
    const piece = cropDevice(ref, area);
    // Оверлеи эталона, которые рисует компонент, — стираем (иначе сверка сравнила бы их с собой).
    if (entry.erase?.length) {
      eraseShapes(
        piece.data,
        piece.width,
        piece.height,
        { x: area.x0, y: area.y0 },
        entry.erase,
        DPR,
      );
    }
    const out = resolve(FIXTURES_DIR, fixtureFileName(entry));
    const image = sharp(piece.data, {
      raw: { width: piece.width, height: piece.height, channels: 4 },
    }).removeAlpha();
    const info = await (entry.format === 'webp'
      ? image.webp({ lossless: true, effort: 4 })
      : image.png({ compressionLevel: 9 })
    ).toFile(out);
    return { entry, piece, bytes: info.size, out };
  }),
);
for (const { entry, piece, bytes } of rows) {
  const { x, y, width, height } = entry.rect;
  console.log(
    `  ${fixtureFileName(entry).padEnd(30)} ${entry.ref}  (${x}; ${y}) ${width}×${height} CSS → ` +
      `${piece.width}×${piece.height} px, ${Math.round(bytes / 1024)} КБ` +
      (entry.erase?.length ? `, стёрто ${entry.erase.length}` : ''),
  );
}
console.log(
  `Фикстуры: ${rows.length} → ${relative(process.cwd(), FIXTURES_DIR) || '.'} за ` +
    `${((performance.now() - started) / 1000).toFixed(1)} с`,
);
