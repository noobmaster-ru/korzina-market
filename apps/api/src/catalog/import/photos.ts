import { readFile, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { ImportPhotos } from './load.ts';

// Фото импорта из папки на диске (catalog-import.ts). Путь из книги не выходит за её пределы.
//
// Unicode: пути в книге — в NFC, а имена папок, созданных на macOS, бывают в NFD («й» — «и» и
// знак краткости, «ё» — «е» и две точки). APFS находит файл по любому написанию, а ext4 на
// сервере — только по тем же байтам: 30.09.2026 на staging так «пропали» четыре папки Садовода
// (277 товаров, локальный сухой прогон ошибок не показал). Поэтому, если файла нет, пробуем тот
// же путь в NFC и в NFD.

/** Файловые операции папки импорта; в тестах — подмена. */
export interface PhotoFs {
  stat(path: string): Promise<{ isFile(): boolean; readonly size: number }>;
  readFile(path: string): Promise<Uint8Array>;
}

const NODE_FS: PhotoFs = { stat, readFile };

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException).code === 'ENOENT';
}

export function folderPhotos(root: string, fs: PhotoFs = NODE_FS): ImportPhotos {
  const base = resolve(root);
  const full = (path: string): string => {
    const target = resolve(base, path);
    if (!target.startsWith(base + sep)) throw new Error(`путь вне папки импорта: ${path}`);
    return target;
  };
  /** Файл по пути из книги: как написан, затем в NFC и в NFD; нет — `null`. */
  const locate = async (path: string): Promise<{ path: string; size: number } | null> => {
    const spellings = new Set([path, path.normalize('NFC'), path.normalize('NFD')]);
    for (const spelling of spellings) {
      const target = full(spelling);
      try {
        const info = await fs.stat(target);
        return info.isFile() ? { path: target, size: info.size } : null;
      } catch (error) {
        if (!isNotFound(error)) throw error;
      }
    }
    return null;
  };
  return {
    size: async (path) => (await locate(path))?.size ?? null,
    async read(path) {
      const found = await locate(path);
      if (found === null) throw new Error(`нет файла ${path}`);
      return fs.readFile(found.path);
    },
  };
}
