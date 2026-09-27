import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createImgproxySigner } from '@tema/storage';
import { createS3Client, type S3Client } from '@tema/storage/s3';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import pino from 'pino';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  IMAGE_CACHE_CONTROL,
  type ImagesProcessContext,
  runImagesProcess,
} from '../src/images/process-job.ts';
import {
  createFakeImgcache,
  type FakeImgcache,
  makePng,
  makeRotatedJpeg,
  type SeededCatalog,
  seedCatalog,
  seedPendingImage,
  TEST_IMGPROXY,
} from './images-helpers.ts';

// images.process (§10) на настоящем PostgreSQL (одноразовая БД), локальном fake-S3 с проверкой
// подписи и fake-imgcache с проверкой подписи URL imgproxy. Внешней сети нет.

let testDb: TestDatabase;
let fake: FakeS3;
let s3: S3Client;
let imgcache: FakeImgcache;
let catalog: SeededCatalog;
let ctx: ImagesProcessContext;
let jpeg: Buffer;
const signer = createImgproxySigner(TEST_IMGPROXY);
const first = { lastAttempt: false } as const;

beforeAll(async () => {
  [testDb, fake, imgcache, jpeg] = await Promise.all([
    createTestDatabase(),
    createFakeS3(),
    createFakeImgcache(),
    makeRotatedJpeg(),
  ]);
  s3 = createS3Client(fake.config());
  catalog = await seedCatalog(testDb.db);
  ctx = {
    db: testDb.db,
    logger: pino({ level: 'silent' }),
    s3,
    warmup: { signer, imgcacheUrl: imgcache.url, timeoutMs: 2_000 },
  };
});

afterAll(async () => {
  await Promise.all([testDb?.destroy(), fake?.close(), imgcache?.close()]);
});

beforeEach(() => {
  imgcache.paths.length = 0;
  imgcache.respondWith(200);
  fake.failNext(0);
});

async function imageRow(id: string) {
  return testDb.db
    .selectFrom('product_images')
    .selectAll()
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

async function catalogVersion(): Promise<number> {
  const row = await testDb.db
    .selectFrom('app_settings')
    .select('catalog_version')
    .executeTakeFirstOrThrow();
  return row.catalog_version;
}

const puts = () => fake.requests.filter((r) => r.method === 'PUT' && r.key.startsWith('images/'));

/** Пресеты в запрошенных URL прогрева: `/img/<подпись>/<пресет>:x2/…`. */
const warmedPresets = () =>
  [...new Set(imgcache.paths.map((path) => (path.split('/')[3] ?? '').split(':')[0]))].sort();

describe('фото товара', () => {
  it('pending → ready: обработанный оригинал в S3 по sha256, размеры, ThumbHash, прогрев card и gallery', async () => {
    fake.put('uploads/a.jpg', jpeg, 'image/jpeg');
    const { imageId } = await seedPendingImage(testDb.db, catalog, 'uploads/a.jpg');
    const version = await catalogVersion();

    const outcome = await runImagesProcess(
      ctx,
      { target: 'product_image', image_id: imageId },
      first,
    );
    expect(outcome).toMatchObject({ status: 'ready', width: 1365, height: 2048, warmed: 8 });
    if (outcome.status !== 'ready') throw new Error('unreachable');
    expect(outcome.key).toMatch(/^images\/[0-9a-f]{64}\.jpg$/);

    const row = await imageRow(imageId);
    expect(row).toMatchObject({
      status: 'ready',
      s3_key: outcome.key,
      width: 1365,
      height: 2048,
      error: null,
      upload_key: 'uploads/a.jpg',
    });
    expect(row.thumbhash?.byteLength).toBeGreaterThan(5);

    const stored = fake.get(outcome.key);
    expect(stored?.contentType).toBe('image/jpeg');
    expect(stored?.cacheControl).toBe(IMAGE_CACHE_CONTROL);
    expect((await sharp(stored?.body).metadata()).exif).toBeUndefined();

    // Прогрев: 2 пресета × @2x/@3x × avif/webp, те же URL, что отдаст API (подпись верна).
    expect(warmedPresets()).toEqual(['card', 'gallery']);
    expect([...imgcache.paths].sort()).toEqual(
      signer.warmupUrls(outcome.key, ['card', 'gallery']).sort(),
    );
    expect(await catalogVersion()).toBe(version + 1);
  });

  it('повтор задачи после успеха — skipped, S3 и БД не трогаются', async () => {
    fake.put('uploads/b.jpg', jpeg, 'image/jpeg');
    const { imageId } = await seedPendingImage(testDb.db, catalog, 'uploads/b.jpg');
    await runImagesProcess(ctx, { target: 'product_image', image_id: imageId }, first);
    const before = await imageRow(imageId);
    const putCount = puts().length;

    const again = await runImagesProcess(
      ctx,
      { target: 'product_image', image_id: imageId },
      first,
    );
    expect(again).toEqual({ status: 'skipped', reason: 'not_pending' });
    expect(puts().length).toBe(putCount);
    expect((await imageRow(imageId)).updated_at).toEqual(before.updated_at);
  });

  it('то же содержимое у другого фото — объект уже в S3, повторной загрузки нет', async () => {
    fake.put('uploads/c.jpg', jpeg, 'image/jpeg');
    const one = await seedPendingImage(testDb.db, catalog, 'uploads/c.jpg');
    const two = await seedPendingImage(testDb.db, catalog, 'uploads/c.jpg');
    await runImagesProcess(ctx, { target: 'product_image', image_id: one.imageId }, first);
    const putCount = puts().length;
    const outcome = await runImagesProcess(
      ctx,
      { target: 'product_image', image_id: two.imageId },
      first,
    );
    expect(outcome.status).toBe('ready');
    expect(puts().length).toBe(putCount);
    expect((await imageRow(two.imageId)).s3_key).toBe((await imageRow(one.imageId)).s3_key);
  });

  it('Hot-товар прогревает ещё и пресет карусели hot', async () => {
    fake.put('uploads/hot.png', await makePng(true), 'image/png');
    const { imageId } = await seedPendingImage(testDb.db, catalog, 'uploads/hot.png', {
      isHot: true,
    });
    const outcome = await runImagesProcess(
      ctx,
      { target: 'product_image', image_id: imageId },
      first,
    );
    expect(outcome).toMatchObject({ status: 'ready', warmed: 12 });
    expect(warmedPresets()).toEqual(['card', 'gallery', 'hot']);
    expect((await imageRow(imageId)).s3_key).toMatch(/\.png$/);
  });

  it('нет загрузки или битый файл — failed с причиной, без повторов', async () => {
    const missing = await seedPendingImage(testDb.db, catalog, 'uploads/missing.jpg');
    expect(
      await runImagesProcess(ctx, { target: 'product_image', image_id: missing.imageId }, first),
    ).toMatchObject({ status: 'failed', reason: 'missing_upload' });
    expect(await imageRow(missing.imageId)).toMatchObject({
      status: 'failed',
      error: 'загрузка не найдена в S3',
      s3_key: null,
    });

    fake.put('uploads/broken.jpg', 'definitely not a jpeg', 'image/jpeg');
    const broken = await seedPendingImage(testDb.db, catalog, 'uploads/broken.jpg');
    expect(
      await runImagesProcess(ctx, { target: 'product_image', image_id: broken.imageId }, first),
    ).toMatchObject({ status: 'failed', reason: 'corrupt' });
    expect((await imageRow(broken.imageId)).status).toBe('failed');
  });

  it('временная ошибка S3 — исключение для повтора; на последней попытке фото failed', async () => {
    fake.put('uploads/flaky.jpg', jpeg, 'image/jpeg');
    const { imageId } = await seedPendingImage(testDb.db, catalog, 'uploads/flaky.jpg');

    fake.failNext(100);
    await expect(
      runImagesProcess(ctx, { target: 'product_image', image_id: imageId }, first),
    ).rejects.toMatchObject({ name: 'S3Error', status: 503, retryable: true });
    expect((await imageRow(imageId)).status).toBe('pending');

    await expect(
      runImagesProcess(ctx, { target: 'product_image', image_id: imageId }, { lastAttempt: true }),
    ).rejects.toMatchObject({ name: 'S3Error' });
    expect(await imageRow(imageId)).toMatchObject({
      status: 'failed',
      error: 'не удалось обработать после повторов: S3 503 SlowDown',
    });
    fake.failNext(0);
  });

  it('ошибка прогрева не валит задачу: фото готово, прогрето 0', async () => {
    fake.put('uploads/cold.jpg', jpeg, 'image/jpeg');
    const { imageId } = await seedPendingImage(testDb.db, catalog, 'uploads/cold.jpg');
    imgcache.respondWith(502);
    const outcome = await runImagesProcess(
      ctx,
      { target: 'product_image', image_id: imageId },
      first,
    );
    expect(outcome).toMatchObject({ status: 'ready', warmed: 0 });
    expect((await imageRow(imageId)).status).toBe('ready');
  });

  it('фото удалили до обработки — skipped', async () => {
    expect(
      await runImagesProcess(
        ctx,
        { target: 'product_image', image_id: '01900000-0000-7000-8000-000000000001' },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'target_missing' });
  });

  it('неверные данные задачи — failed invalid_job без исключения', async () => {
    expect(await runImagesProcess(ctx, { target: 'nope' }, first)).toMatchObject({
      status: 'failed',
      reason: 'invalid_job',
    });
  });
});

describe('аватар поставщика, картинки категории и плитки', () => {
  it('аватар: avatar_* и журнал от системы; прогрев supplier-thumb и supplier-hero', async () => {
    fake.put('uploads/avatar.jpg', jpeg, 'image/jpeg');
    const job = {
      target: 'supplier_avatar',
      supplier_id: catalog.supplierId,
      upload_key: 'uploads/avatar.jpg',
    } as const;
    const outcome = await runImagesProcess(ctx, job, first);
    expect(outcome).toMatchObject({ status: 'ready', warmed: 8 });
    if (outcome.status !== 'ready') throw new Error('unreachable');
    expect(warmedPresets()).toEqual(['supplier-hero', 'supplier-thumb']);

    const supplier = await testDb.db
      .selectFrom('suppliers')
      .selectAll()
      .where('id', '=', catalog.supplierId)
      .executeTakeFirstOrThrow();
    expect(supplier).toMatchObject({ avatar_key: outcome.key, avatar_w: 1365, avatar_h: 2048 });
    expect(supplier.avatar_thumbhash?.byteLength).toBeGreaterThan(5);

    const log = await testDb.db
      .selectFrom('audit_log')
      .selectAll()
      .where('entity_id', '=', catalog.supplierId)
      .execute();
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({
      actor_id: null,
      action: 'image_processed',
      entity: 'suppliers',
    });

    // Повтор той же загрузки: ключ не изменился — ни правки, ни новой версии каталога.
    const version = await catalogVersion();
    expect((await runImagesProcess(ctx, job, first)).status).toBe('ready');
    expect(await catalogVersion()).toBe(version);
  });

  it('картинка подкатегории (thumb) и плитки (tile) → image_key', async () => {
    fake.put('uploads/cat.png', await makePng(false), 'image/png');
    const category = await runImagesProcess(
      ctx,
      { target: 'category_image', category_id: catalog.subId, upload_key: 'uploads/cat.png' },
      first,
    );
    expect(warmedPresets()).toEqual(['thumb']);
    imgcache.paths.length = 0;
    const tile = await runImagesProcess(
      ctx,
      { target: 'tile_image', tile_id: catalog.tileId, upload_key: 'uploads/cat.png' },
      first,
    );
    expect(warmedPresets()).toEqual(['tile']);
    if (category.status !== 'ready' || tile.status !== 'ready') throw new Error('not ready');

    const sub = await testDb.db
      .selectFrom('categories')
      .select('image_key')
      .where('id', '=', catalog.subId)
      .executeTakeFirstOrThrow();
    const tileRow = await testDb.db
      .selectFrom('tiles')
      .select('image_key')
      .where('id', '=', catalog.tileId)
      .executeTakeFirstOrThrow();
    expect(sub.image_key).toBe(category.key);
    expect(tileRow.image_key).toBe(tile.key);
  });

  it('битая загрузка аватара — failed и запись image_failed в журнале, аватар прежний', async () => {
    fake.put('uploads/bad-avatar.gif', 'GIF89a-broken', 'image/gif');
    const before = await testDb.db
      .selectFrom('suppliers')
      .select('avatar_key')
      .where('id', '=', catalog.supplierId)
      .executeTakeFirstOrThrow();
    const outcome = await runImagesProcess(
      ctx,
      {
        target: 'supplier_avatar',
        supplier_id: catalog.supplierId,
        upload_key: 'uploads/bad-avatar.gif',
      },
      first,
    );
    expect(outcome).toMatchObject({ status: 'failed', reason: 'corrupt' });
    const after = await testDb.db
      .selectFrom('suppliers')
      .select('avatar_key')
      .where('id', '=', catalog.supplierId)
      .executeTakeFirstOrThrow();
    expect(after.avatar_key).toBe(before.avatar_key);
    const failed = await testDb.db
      .selectFrom('audit_log')
      .selectAll()
      .where('action', '=', 'image_failed')
      .execute();
    expect(failed.map((e) => e.diff)).toEqual([
      { upload_key: 'uploads/bad-avatar.gif', error: 'файл не читается как изображение' },
    ]);
  });
});

describe('без прогрева', () => {
  it('warmup не настроен — обработка без запросов к imgcache', async () => {
    fake.put('uploads/nowarm.jpg', jpeg, 'image/jpeg');
    const { imageId } = await seedPendingImage(testDb.db, catalog, 'uploads/nowarm.jpg');
    const outcome = await runImagesProcess(
      { ...ctx, warmup: undefined },
      { target: 'product_image', image_id: imageId },
      first,
    );
    expect(outcome).toMatchObject({ status: 'ready', warmed: 0 });
    expect(imgcache.paths).toEqual([]);
  });
});
