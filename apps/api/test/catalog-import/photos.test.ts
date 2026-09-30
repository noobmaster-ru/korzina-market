import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { folderPhotos, type PhotoFs } from '../../src/catalog/import/photos.ts';

// Фото импорта из папки: путь из книги (NFC) находит папку, имя которой записано в NFD, как
// бывает у папок с macOS; ext4 сравнивает имена по байтам (staging, 30.09.2026). Подменная ФС
// ведёт себя как ext4 на любой машине; последний тест — на настоящей ФС.

const BOOK_PATH = 'supply_photos/Нижнее бельё 2Б-58/6392.jpg';

function enoent(path: string): Error {
  return Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
}

/** ФС с точным сравнением имён: ключ — абсолютный путь, `null` — папка. */
function exactFs(entries: Readonly<Record<string, Uint8Array | null>>): PhotoFs {
  const lookup = (path: string) => {
    if (!(path in entries)) throw enoent(path);
    return entries[path] ?? null;
  };
  return {
    stat: async (path) => {
      const bytes = lookup(path);
      return { isFile: () => bytes !== null, size: bytes?.length ?? 0 };
    },
    readFile: async (path) => {
      const bytes = lookup(path);
      if (bytes === null) throw new Error(`EISDIR: ${path}`);
      return bytes;
    },
  };
}

describe('folderPhotos', () => {
  it('находит папку с именем в NFD по пути из книги в NFC', async () => {
    const photo = new Uint8Array([1, 2, 3]);
    const photos = folderPhotos(
      '/import',
      exactFs({ [`/import/${BOOK_PATH.normalize('NFD')}`]: photo }),
    );
    expect(BOOK_PATH.normalize('NFD')).not.toBe(BOOK_PATH);
    expect(await photos.size(BOOK_PATH)).toBe(3);
    expect(await photos.read(BOOK_PATH)).toEqual(photo);
  });

  it('находит папку в NFC по пути в NFD', async () => {
    const photos = folderPhotos(
      '/import',
      exactFs({ [`/import/${BOOK_PATH}`]: new Uint8Array(5) }),
    );
    expect(await photos.size(BOOK_PATH.normalize('NFD'))).toBe(5);
  });

  it('путь как в книге — первым, если есть оба написания', async () => {
    const photos = folderPhotos(
      '/import',
      exactFs({
        [`/import/${BOOK_PATH}`]: new Uint8Array(7),
        [`/import/${BOOK_PATH.normalize('NFD')}`]: new Uint8Array(9),
      }),
    );
    expect(await photos.size(BOOK_PATH)).toBe(7);
    expect(await photos.size(BOOK_PATH.normalize('NFD'))).toBe(9);
  });

  it('нет файла ни в одном написании — null, чтение — ошибка', async () => {
    const photos = folderPhotos('/import', exactFs({}));
    expect(await photos.size(BOOK_PATH)).toBeNull();
    await expect(photos.read(BOOK_PATH)).rejects.toThrow(`нет файла ${BOOK_PATH}`);
  });

  it('папка вместо файла — null', async () => {
    const photos = folderPhotos('/import', exactFs({ '/import/supply_photos': null }));
    expect(await photos.size('supply_photos')).toBeNull();
  });

  it('путь вне папки импорта — ошибка', async () => {
    const photos = folderPhotos('/import', exactFs({ '/etc/passwd': new Uint8Array(1) }));
    await expect(photos.size('../etc/passwd')).rejects.toThrow('путь вне папки импорта');
  });

  it('ошибка ФС, кроме «нет файла», не прячется', async () => {
    const denied = Object.assign(new Error('EACCES'), { code: 'EACCES' });
    const photos = folderPhotos('/import', {
      stat: async () => {
        throw denied;
      },
      readFile: async () => new Uint8Array(),
    });
    await expect(photos.size(BOOK_PATH)).rejects.toBe(denied);
  });

  describe('на диске', () => {
    let root: string;
    beforeAll(async () => {
      root = await mkdtemp(join(tmpdir(), 'tema-import-photos-'));
      const folder = join(root, 'supply_photos', 'Нижнее бельё 2Б-58'.normalize('NFD'));
      await mkdir(folder, { recursive: true });
      await writeFile(join(folder, '6392.jpg'), new Uint8Array([9, 9]));
    });
    afterAll(async () => {
      await rm(root, { recursive: true, force: true });
    });

    it('папка в NFD находится по пути из книги', async () => {
      const photos = folderPhotos(root);
      expect(await photos.size(BOOK_PATH)).toBe(2);
      expect([...(await photos.read(BOOK_PATH))]).toEqual([9, 9]);
    });
  });
});
