// Загрузка эталонов visual/refs/<id>.png (их готовит `pnpm --filter @tema/ui refs`).
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { refsManifest } from '../refs.manifest.ts';
import { decodePng } from './image.ts';
import { refPath } from './paths.ts';
import type { RefEntry, RGBAImage } from './types.ts';

const cache = new Map<string, Promise<RGBAImage>>();

export function getRefEntry(id: string): RefEntry {
  const entry = refsManifest[id];
  if (!entry) {
    throw new Error(
      `Эталона ${id} нет в visual/refs.manifest.ts (есть: ${Object.keys(refsManifest).join(', ')})`,
    );
  }
  return entry;
}

/**
 * Эталон в sRGB, 1170×2156 device px, (0,0) — верх webview. Кэшируется в процессе:
 * картинку не изменять (для правок — копия).
 */
export function loadRef(id: string): Promise<RGBAImage> {
  getRefEntry(id);
  let pending = cache.get(id);
  if (!pending) {
    const path = refPath(id);
    pending = (async () => {
      if (!existsSync(path)) {
        throw new Error(`Нет эталона ${path}: запусти \`pnpm --filter @tema/ui refs\``);
      }
      return decodePng(await readFile(path));
    })();
    pending.catch(() => cache.delete(id));
    cache.set(id, pending);
  }
  return pending;
}
