import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32 } from 'node:zlib';
import type { Database } from '@tema/db';
import { type ImgproxyConfig, signImgproxyPath } from '@tema/storage';
import { sql } from 'kysely';
import sharp from 'sharp';

// Общие помощники тестов images.process: тестовые картинки (sharp), fake-imgcache и
// минимальный каталог в БД.

/** Dev-ключ и соль imgproxy (infra/imgproxy/dev.env, заведомо НЕсекретные). */
export const TEST_IMGPROXY: ImgproxyConfig = {
  key: '74656d612d6465762d696d6770726f78792d6b65792d4e4f542d534543524554',
  salt: '74656d612d6465762d696d6770726f78792d73616c742d4e4f542d534543524554',
  sourcePrefix: 's3://tema-test/',
};

/** JPEG 3000×2000 с EXIF Orientation=6 (повернуть на 90°) и полем камеры в EXIF. */
export function makeRotatedJpeg(
  color: { r: number; g: number; b: number } = { r: 200, g: 30, b: 60 },
): Promise<Buffer> {
  return sharp({ create: { width: 3000, height: 2000, channels: 3, background: color } })
    .jpeg({ quality: 80 })
    .withMetadata({ orientation: 6 })
    .withExifMerge({ IFD0: { Make: 'TestPhone' } })
    .toBuffer();
}

/** PNG 300×200: прозрачный (alpha 0.5) или с непрозрачным альфа-каналом. */
export function makePng(transparent: boolean): Promise<Buffer> {
  return sharp({
    create: {
      width: 300,
      height: 200,
      channels: 4,
      background: { r: 20, g: 120, b: 220, alpha: transparent ? 0.5 : 1 },
    },
  })
    .png()
    .toBuffer();
}

/** AVIF 640×480 (кодек AV1): непрозрачный или с прозрачностью (alpha 0.5). */
export function makeAvif(transparent: boolean): Promise<Buffer> {
  return sharp({
    create: {
      width: 640,
      height: 480,
      channels: transparent ? 4 : 3,
      background: { r: 200, g: 30, b: 60, alpha: transparent ? 0.5 : 1 },
    },
  })
    .avif({ effort: 0 })
    .toBuffer();
}

/**
 * PNG с заголовком IHDR на `width`×`height` без настоящих пикселей: проверка предела
 * разрешения без создания огромной картинки (CRC заголовка пересчитан).
 */
export async function makeHugePngHeader(width: number, height: number): Promise<Buffer> {
  const png = Buffer.from(await makePng(false));
  // Сигнатура (8) + длина (4) + «IHDR» (4) → ширина и высота.
  png.writeUInt32BE(width, 16);
  png.writeUInt32BE(height, 20);
  png.writeUInt32BE(crc32(png.subarray(12, 29)) >>> 0, 29);
  return png;
}

export interface FakeImgcache extends AsyncDisposable {
  readonly url: string;
  /** Запрошенные пути `/img/…` в порядке прихода. */
  readonly paths: string[];
  /** Ответить этим статусом на все следующие запросы. */
  respondWith(status: number): void;
  close(): Promise<void>;
}

/**
 * imgcache для тестов: как nginx + imgproxy проверяет подпись URL (неверная — 403) и отвечает
 * картинкой с `X-Cache-Status: MISS`.
 */
export async function createFakeImgcache(
  config: ImgproxyConfig = TEST_IMGPROXY,
): Promise<FakeImgcache> {
  const paths: string[] = [];
  let status = 200;
  const server = createServer((req, res) => {
    const path = req.url ?? '/';
    paths.push(path);
    const m = /^\/img\/([\w-]{43})(\/.+)$/.exec(path);
    if (m === null || signImgproxyPath(m[2] as string, config.key, config.salt) !== m[1]) {
      res.writeHead(403).end('bad signature');
      return;
    }
    res.writeHead(status, { 'x-cache-status': 'MISS', 'content-type': 'image/webp' });
    res.end(status === 200 ? 'img' : 'error');
  });
  server.keepAliveTimeout = 1_000;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const close = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };
  return {
    url: `http://127.0.0.1:${port}`,
    paths,
    respondWith: (next) => {
      status = next;
    },
    close,
    [Symbol.asyncDispose]: close,
  };
}

export interface SeededCatalog {
  readonly rootId: string;
  readonly subId: string;
  readonly supplierId: string;
  readonly tileId: string;
}

/** Корневая категория, подкатегория, поставщик и плитка — напрямую в БД. */
export async function seedCatalog(db: Database): Promise<SeededCatalog> {
  const root = await db
    .insertInto('categories')
    .values({ title: 'Одежда' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const sub = await db
    .insertInto('categories')
    .values({ title: 'Куртки', parent_id: root.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  const supplier = await db
    .insertInto('suppliers')
    .values({ name: 'Поставщик 🍓' })
    .returning('id')
    .executeTakeFirstOrThrow();
  const tile = await db
    .insertInto('tiles')
    .values({ title: 'Одежда', target_type: 'category', target_id: root.id })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { rootId: root.id, subId: sub.id, supplierId: supplier.id, tileId: tile.id };
}

/** Товар и фото в статусе pending с загрузкой `uploadKey`. */
export async function seedPendingImage(
  db: Database,
  catalog: SeededCatalog,
  uploadKey: string,
  options: { readonly isHot?: boolean } = {},
): Promise<{ productId: string; imageId: string }> {
  const product = await db
    .insertInto('products')
    .values({
      supplier_id: catalog.supplierId,
      category_id: catalog.subId,
      title: 'Куртка',
      price_rub: 999_00,
      is_hot: options.isHot ?? false,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const image = await db
    .insertInto('product_images')
    .values({ product_id: product.id, upload_key: uploadKey })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { productId: product.id, imageId: image.id };
}

/**
 * Колонка ожидаемой загрузки (миграция 20260927100300_pending_image_uploads) — её ставит
 * CatalogWriter вместе с задачей.
 */
const PENDING_COLUMN = {
  suppliers: 'avatar_upload_key',
  categories: 'image_upload_key',
  tiles: 'image_upload_key',
} as const;

export type SingleImageTable = keyof typeof PENDING_COLUMN;

/** Как CatalogWriter: загрузка `key` ждёт обработки (`null` — картинку удалили). */
export async function setPendingUpload(
  db: Database,
  table: SingleImageTable,
  id: string,
  key: string | null,
): Promise<void> {
  await sql`UPDATE ${sql.table(table)} SET ${sql.ref(PENDING_COLUMN[table])} = ${key} WHERE id = ${id}`.execute(
    db,
  );
}

/** Ожидаемая загрузка сущности. */
export async function pendingUpload(
  db: Database,
  table: SingleImageTable,
  id: string,
): Promise<string | null> {
  const { rows } = await sql<{ pending: string | null }>`
    SELECT ${sql.ref(PENDING_COLUMN[table])} AS pending FROM ${sql.table(table)} WHERE id = ${id}
  `.execute(db);
  return rows[0]?.pending ?? null;
}
