import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createImgproxySigner } from '@tema/storage';
import { createS3Client, type S3Client } from '@tema/storage/s3';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import pino from 'pino';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  failDeadImagesJob,
  IMAGE_CACHE_CONTROL,
  type ImagesProcessContext,
  INTERRUPTED_MESSAGE,
  runImagesProcess,
} from '../src/images/process-job.ts';
import {
  createFakeImgcache,
  type FakeImgcache,
  makePng,
  makeRotatedJpeg,
  pendingUpload,
  type SeededCatalog,
  seedCatalog,
  seedPendingImage,
  setPendingUpload,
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

/** Ещё одно фото в pending у существующего товара. */
async function seedPendingImageFor(productId: string, uploadKey: string): Promise<string> {
  const row = await testDb.db
    .insertInto('product_images')
    .values({ product_id: productId, upload_key: uploadKey })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

const puts = () => fake.requests.filter((r) => r.method === 'PUT' && r.key.startsWith('images/'));

/** Пресеты в запрошенных URL прогрева: `/img/<подпись>/<пресет>:x2/…`. */
const warmedPresets = () =>
  [...new Set(imgcache.paths.map((path) => (path.split('/')[3] ?? '').split(':')[0]))].sort();

async function supplierAvatar(id: string) {
  return testDb.db
    .selectFrom('suppliers')
    .select(['avatar_key', 'avatar_w', 'avatar_h', 'avatar_thumbhash'])
    .where('id', '=', id)
    .executeTakeFirstOrThrow();
}

async function newSupplier(): Promise<string> {
  const row = await testDb.db
    .insertInto('suppliers')
    .values({ name: `Поставщик ${Math.random()}` })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

const avatarJob = (supplierId: string, key: string) =>
  ({ target: 'supplier_avatar', supplier_id: supplierId, upload_key: key }) as const;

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

  it('товар стал Hot после обработки фото: product_hot прогревает hot у готовых фото', async () => {
    fake.put('uploads/later-hot.jpg', jpeg, 'image/jpeg');
    const { productId, imageId } = await seedPendingImage(
      testDb.db,
      catalog,
      'uploads/later-hot.jpg',
    );
    await runImagesProcess(ctx, { target: 'product_image', image_id: imageId }, first);
    expect(warmedPresets()).toEqual(['card', 'gallery']);
    const job = { target: 'product_hot', product_id: productId } as const;

    // Пока товар не Hot — прогревать нечего.
    imgcache.paths.length = 0;
    expect(await runImagesProcess(ctx, job, first)).toEqual({
      status: 'skipped',
      reason: 'not_hot',
    });
    expect(imgcache.paths).toEqual([]);

    await testDb.db
      .updateTable('products')
      .set({ is_hot: true })
      .where('id', '=', productId)
      .execute();
    // Фото в pending (ещё обрабатывается) не трогаем: его прогреет своя задача.
    await seedPendingImageFor(productId, 'uploads/later-hot-2.jpg');
    expect(await runImagesProcess(ctx, job, first)).toEqual({
      status: 'warmed',
      photos: 1,
      warmed: 4,
    });
    const { s3_key } = await imageRow(imageId);
    expect([...imgcache.paths].sort()).toEqual(signer.warmupUrls(s3_key ?? '', ['hot']).sort());

    expect(
      await runImagesProcess(
        ctx,
        { target: 'product_hot', product_id: '01900000-0000-7000-8000-000000000002' },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'target_missing' });
  });

  it('Hot включили, пока фото обрабатывалось: пресеты берутся после записи фото', async () => {
    fake.put('uploads/racing-hot.jpg', jpeg, 'image/jpeg');
    const { productId, imageId } = await seedPendingImage(
      testDb.db,
      catalog,
      'uploads/racing-hot.jpg',
    );
    // Модератор включает Hot в момент скачивания загрузки из S3.
    const racing: ImagesProcessContext = {
      ...ctx,
      s3: {
        ...s3,
        getObject: async (key, options) => {
          await testDb.db
            .updateTable('products')
            .set({ is_hot: true })
            .where('id', '=', productId)
            .execute();
          return s3.getObject(key, options);
        },
      },
    };
    expect(
      await runImagesProcess(racing, { target: 'product_image', image_id: imageId }, first),
    ).toMatchObject({ status: 'ready', warmed: 12 });
    expect(warmedPresets()).toEqual(['card', 'gallery', 'hot']);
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

  it('прошлая попытка оборвалась вместе с процессом — файл не декодируется, фото failed', async () => {
    fake.put('uploads/oom.png', await makePng(true), 'image/png');
    const { imageId } = await seedPendingImage(testDb.db, catalog, 'uploads/oom.png');
    const outcome = await runImagesProcess(
      ctx,
      { target: 'product_image', image_id: imageId },
      { lastAttempt: false, previousAttemptDied: true },
    );
    expect(outcome).toEqual({
      status: 'failed',
      reason: 'interrupted',
      message: INTERRUPTED_MESSAGE,
    });
    expect(fake.requests.some((r) => r.key === 'uploads/oom.png')).toBe(false);
    expect(await imageRow(imageId)).toMatchObject({ status: 'failed', error: INTERRUPTED_MESSAGE });
  });

  it('очередь недоставленных: фото, оставшееся в pending, становится failed', async () => {
    const died = await seedPendingImage(testDb.db, catalog, 'uploads/died.jpg');
    const job = { target: 'product_image', image_id: died.imageId } as const;
    expect(await failDeadImagesJob(ctx, job, true)).toMatchObject({
      status: 'failed',
      reason: 'interrupted',
    });
    expect(await imageRow(died.imageId)).toMatchObject({
      status: 'failed',
      error: INTERRUPTED_MESSAGE,
    });
    // Уже помеченное на последней попытке не перезаписывается.
    expect(await failDeadImagesJob(ctx, job, false)).toEqual({
      status: 'skipped',
      reason: 'not_pending',
    });
    expect((await imageRow(died.imageId)).error).toBe(INTERRUPTED_MESSAGE);

    const exhausted = await seedPendingImage(testDb.db, catalog, 'uploads/exhausted.jpg');
    await failDeadImagesJob(ctx, { target: 'product_image', image_id: exhausted.imageId }, false);
    expect(await imageRow(exhausted.imageId)).toMatchObject({
      status: 'failed',
      error: 'не удалось обработать после повторов: сбой обработки',
    });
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
    const job = avatarJob(catalog.supplierId, 'uploads/avatar.jpg');
    await setPendingUpload(testDb.db, 'suppliers', catalog.supplierId, job.upload_key);
    const outcome = await runImagesProcess(ctx, job, first);
    expect(outcome).toMatchObject({ status: 'ready', warmed: 8 });
    if (outcome.status !== 'ready') throw new Error('unreachable');
    expect(warmedPresets()).toEqual(['supplier-hero', 'supplier-thumb']);

    const supplier = await supplierAvatar(catalog.supplierId);
    expect(supplier).toMatchObject({ avatar_key: outcome.key, avatar_w: 1365, avatar_h: 2048 });
    expect(supplier.avatar_thumbhash?.byteLength).toBeGreaterThan(5);
    // Загрузка обработана — больше не ожидается.
    expect(await pendingUpload(testDb.db, 'suppliers', catalog.supplierId)).toBeNull();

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
      diff: { upload_key: 'uploads/avatar.jpg', avatar_key: [null, outcome.key] },
    });

    // Повтор той же задачи после успеха: ни правки, ни новой версии каталога.
    const version = await catalogVersion();
    expect(await runImagesProcess(ctx, job, first)).toEqual({
      status: 'skipped',
      reason: 'not_pending',
    });
    expect(await catalogVersion()).toBe(version);
  });

  it('картинка подкатегории (thumb) и плитки (tile) → image_key', async () => {
    fake.put('uploads/cat.png', await makePng(false), 'image/png');
    await setPendingUpload(testDb.db, 'categories', catalog.subId, 'uploads/cat.png');
    await setPendingUpload(testDb.db, 'tiles', catalog.tileId, 'uploads/cat.png');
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
    expect(await pendingUpload(testDb.db, 'categories', catalog.subId)).toBeNull();
    expect(await pendingUpload(testDb.db, 'tiles', catalog.tileId)).toBeNull();
  });

  it('битая загрузка аватара — failed и запись image_failed в журнале, аватар прежний', async () => {
    fake.put('uploads/bad-avatar.gif', 'GIF89a-broken', 'image/gif');
    await setPendingUpload(testDb.db, 'suppliers', catalog.supplierId, 'uploads/bad-avatar.gif');
    const before = await supplierAvatar(catalog.supplierId);
    const outcome = await runImagesProcess(
      ctx,
      avatarJob(catalog.supplierId, 'uploads/bad-avatar.gif'),
      first,
    );
    expect(outcome).toMatchObject({ status: 'failed', reason: 'corrupt' });
    expect((await supplierAvatar(catalog.supplierId)).avatar_key).toBe(before.avatar_key);
    expect(await pendingUpload(testDb.db, 'suppliers', catalog.supplierId)).toBeNull();
    const failed = await testDb.db
      .selectFrom('audit_log')
      .selectAll()
      .where('action', '=', 'image_failed')
      .execute();
    expect(failed.map((e) => e.diff)).toEqual([
      { upload_key: 'uploads/bad-avatar.gif', error: 'файл не читается как изображение' },
    ]);
  });

  it('тот же файл ещё раз: ключ прежний, но строка обновлена (updated_at), версия каталога та же', async () => {
    // Админка ждёт конец обработки по updated_at и признаку ожидания (use-media-record.ts):
    // ключ по sha256 при повторной загрузке того же файла не меняется.
    const supplierId = await newSupplier();
    fake.put('uploads/same-1.jpg', jpeg, 'image/jpeg');
    fake.put('uploads/same-2.jpg', jpeg, 'image/jpeg');
    await setPendingUpload(testDb.db, 'suppliers', supplierId, 'uploads/same-1.jpg');
    const firstRun = await runImagesProcess(
      ctx,
      avatarJob(supplierId, 'uploads/same-1.jpg'),
      first,
    );
    if (firstRun.status !== 'ready') throw new Error('не обработан');

    await setPendingUpload(testDb.db, 'suppliers', supplierId, 'uploads/same-2.jpg');
    const stamp = async () =>
      (
        await testDb.db
          .selectFrom('suppliers')
          .select('updated_at')
          .where('id', '=', supplierId)
          .executeTakeFirstOrThrow()
      ).updated_at.getTime();
    const before = await stamp();
    const version = await catalogVersion();
    const again = await runImagesProcess(ctx, avatarJob(supplierId, 'uploads/same-2.jpg'), first);
    expect(again).toMatchObject({ status: 'ready', key: firstRun.key });
    expect((await supplierAvatar(supplierId)).avatar_key).toBe(firstRun.key);
    expect(await pendingUpload(testDb.db, 'suppliers', supplierId)).toBeNull();
    expect(await stamp()).toBeGreaterThan(before);
    // Публичный каталог не изменился: сброс ожидания версию не поднимает (миграция 20260927100300).
    expect(await catalogVersion()).toBe(version);

    // Окончательная ошибка тоже снимает только ожидание — без новой версии каталога.
    fake.put('uploads/same-bad.gif', 'GIF89a-broken', 'image/gif');
    await setPendingUpload(testDb.db, 'suppliers', supplierId, 'uploads/same-bad.gif');
    expect(
      await runImagesProcess(ctx, avatarJob(supplierId, 'uploads/same-bad.gif'), first),
    ).toMatchObject({ status: 'failed' });
    expect(await catalogVersion()).toBe(version);
  });
});

describe('баннер бота (§12.8)', () => {
  async function banner(key: string) {
    return testDb.db
      .selectFrom('bot_assets')
      .selectAll()
      .where('key', '=', key)
      .executeTakeFirstOrThrow();
  }

  it('s3_key и размеры, кэш file_id сброшен, без прогрева и без новой версии каталога', async () => {
    fake.put('uploads/banner.jpg', jpeg, 'image/jpeg');
    // Прежний баннер уже уходил в Telegram: его file_id новому не подходит.
    await testDb.db
      .updateTable('bot_assets')
      .set({
        s3_key: 'images/old.jpg',
        width: 10,
        height: 10,
        telegram_file_id: 'AgAC-old',
        telegram_file_key: 'images/old.jpg',
        upload_key: 'uploads/banner.jpg',
      })
      .where('key', '=', 'b1')
      .execute();
    const version = await catalogVersion();

    const outcome = await runImagesProcess(
      ctx,
      { target: 'bot_banner', banner: 'b1', upload_key: 'uploads/banner.jpg' },
      first,
    );
    expect(outcome).toMatchObject({ status: 'ready', warmed: 0 });
    if (outcome.status !== 'ready') throw new Error('unreachable');
    expect(imgcache.paths).toEqual([]);
    expect(await banner('b1')).toMatchObject({
      s3_key: outcome.key,
      width: 1365,
      height: 2048,
      upload_key: null,
      telegram_file_id: null,
      telegram_file_key: null,
    });
    const log = await testDb.db
      .selectFrom('audit_log')
      .select(['entity', 'action', 'diff'])
      .where('entity', '=', 'bot_assets')
      .execute();
    expect(log).toEqual([
      {
        entity: 'bot_assets',
        action: 'image_processed',
        diff: { upload_key: 'uploads/banner.jpg', s3_key: ['images/old.jpg', outcome.key] },
      },
    ]);
    // Баннер — не каталог: общий кэш каталога не сбрасывается.
    expect(await catalogVersion()).toBe(version);
  });

  it('баннер заменили или убрали, пока задача ждала, — skipped', async () => {
    fake.put('uploads/banner-old.jpg', jpeg, 'image/jpeg');
    await testDb.db
      .updateTable('bot_assets')
      .set({ upload_key: 'uploads/banner-new.jpg' })
      .where('key', '=', 'b3')
      .execute();
    expect(
      await runImagesProcess(
        ctx,
        { target: 'bot_banner', banner: 'b3', upload_key: 'uploads/banner-old.jpg' },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'not_pending' });
    expect(
      await runImagesProcess(
        ctx,
        { target: 'bot_banner', banner: 'b9', upload_key: 'uploads/banner-old.jpg' },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'target_missing' });
    expect((await banner('b3')).s3_key).toBeNull();
  });
});

describe('старая задача не перезаписывает новую или удалённую картинку', () => {
  it('аватар удалили, пока задача ждала в очереди, — задача skipped, аватара нет', async () => {
    const supplierId = await newSupplier();
    fake.put('uploads/removed.jpg', jpeg, 'image/jpeg');
    await setPendingUpload(testDb.db, 'suppliers', supplierId, 'uploads/removed.jpg');
    // removeSupplierAvatar: и ключ картинки, и ожидаемая загрузка — NULL.
    await setPendingUpload(testDb.db, 'suppliers', supplierId, null);

    expect(
      await runImagesProcess(ctx, avatarJob(supplierId, 'uploads/removed.jpg'), first),
    ).toEqual({ status: 'skipped', reason: 'not_pending' });
    expect((await supplierAvatar(supplierId)).avatar_key).toBeNull();
    expect(fake.requests.some((r) => r.key === 'uploads/removed.jpg')).toBe(false);
  });

  it('A падает на S3, B загружен и обработан, повтор A — skipped, остаётся B', async () => {
    const supplierId = await newSupplier();
    fake.put('uploads/a-avatar.jpg', jpeg, 'image/jpeg');
    fake.put('uploads/b-avatar.png', await makePng(true), 'image/png');
    await setPendingUpload(testDb.db, 'suppliers', supplierId, 'uploads/a-avatar.jpg');

    fake.failNext(100);
    await expect(
      runImagesProcess(ctx, avatarJob(supplierId, 'uploads/a-avatar.jpg'), first),
    ).rejects.toMatchObject({ name: 'S3Error' });
    fake.failNext(0);

    await setPendingUpload(testDb.db, 'suppliers', supplierId, 'uploads/b-avatar.png');
    const b = await runImagesProcess(ctx, avatarJob(supplierId, 'uploads/b-avatar.png'), first);
    if (b.status !== 'ready') throw new Error('B не обработан');

    expect(
      await runImagesProcess(ctx, avatarJob(supplierId, 'uploads/a-avatar.jpg'), first),
    ).toEqual({ status: 'skipped', reason: 'not_pending' });
    expect((await supplierAvatar(supplierId)).avatar_key).toBe(b.key);
  });

  it('картинку категории заменили во время обработки — результат не записывается', async () => {
    fake.put('uploads/old-cat.jpg', jpeg, 'image/jpeg');
    await setPendingUpload(testDb.db, 'categories', catalog.rootId, 'uploads/old-cat.jpg');
    const replacing: ImagesProcessContext = {
      ...ctx,
      s3: {
        ...s3,
        getObject: async (key, options) => {
          // Модератор загрузил новую картинку, пока worker скачивал старую.
          await setPendingUpload(testDb.db, 'categories', catalog.rootId, 'uploads/new-cat.jpg');
          return s3.getObject(key, options);
        },
      },
    };
    expect(
      await runImagesProcess(
        replacing,
        {
          target: 'category_image',
          category_id: catalog.rootId,
          upload_key: 'uploads/old-cat.jpg',
        },
        first,
      ),
    ).toEqual({ status: 'skipped', reason: 'not_pending' });
    const root = await testDb.db
      .selectFrom('categories')
      .select('image_key')
      .where('id', '=', catalog.rootId)
      .executeTakeFirstOrThrow();
    expect(root.image_key).toBeNull();
    expect(await pendingUpload(testDb.db, 'categories', catalog.rootId)).toBe(
      'uploads/new-cat.jpg',
    );
  });

  it('очередь недоставленных снимает ожидание плитки и пишет журнал один раз', async () => {
    const job = {
      target: 'tile_image',
      tile_id: catalog.tileId,
      upload_key: 'uploads/dead-tile.jpg',
    } as const;
    await setPendingUpload(testDb.db, 'tiles', catalog.tileId, job.upload_key);
    expect(await failDeadImagesJob(ctx, job, true)).toMatchObject({
      status: 'failed',
      reason: 'interrupted',
    });
    expect(await pendingUpload(testDb.db, 'tiles', catalog.tileId)).toBeNull();
    expect(await failDeadImagesJob(ctx, job, true)).toEqual({
      status: 'skipped',
      reason: 'not_pending',
    });
    const entries = await testDb.db
      .selectFrom('audit_log')
      .select('diff')
      .where('entity_id', '=', catalog.tileId)
      .where('action', '=', 'image_failed')
      .execute();
    expect(entries.map((e) => e.diff)).toEqual([
      { upload_key: 'uploads/dead-tile.jpg', error: INTERRUPTED_MESSAGE },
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
