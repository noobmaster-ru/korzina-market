import { randomUUID } from 'node:crypto';
import { JOB_QUEUES } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { fromKysely, PgBoss } from 'pg-boss';
import pino from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// Адаптер постановки задач из CatalogWriter (apps/api). Импорт через границу приложений — только
// в тесте: связку «API ставит задачу в своей транзакции → worker её выполняет» с настоящим
// pg-boss можно проверить только здесь (в apps/api зависимости pg-boss пока нет).
import { pgBossCatalogJobs } from '../../api/src/catalog/writer-jobs.ts';
import type { ImagesProcessOutcome } from '../src/images/process-job.ts';
import { IMAGES_PROCESS_QUEUE_OPTIONS, registerImagesProcess } from '../src/jobs/images-process.ts';
import {
  createFakeImgcache,
  type FakeImgcache,
  makeRotatedJpeg,
  type SeededCatalog,
  seedCatalog,
  TEST_IMGPROXY,
} from './images-helpers.ts';

// images.process целиком: задача ставится в транзакции Kysely через pg-boss 12
// (`send(..., { db })`), воркер pg-boss её забирает, фото становится ready, пресеты прогреты.
// Ошибка в транзакции — ни строки фото, ни задачи.

const queue = JOB_QUEUES.imagesProcess;
let testDb: TestDatabase;
let fake: FakeS3;
let imgcache: FakeImgcache;
let boss: PgBoss;
let catalog: SeededCatalog;
let productId: string;

beforeAll(async () => {
  [testDb, fake, imgcache] = await Promise.all([
    createTestDatabase(),
    createFakeS3(),
    createFakeImgcache(),
  ]);
  catalog = await seedCatalog(testDb.db);
  const product = await testDb.db
    .insertInto('products')
    .values({
      supplier_id: catalog.supplierId,
      category_id: catalog.subId,
      title: 'Товар',
      price_rub: 100_00,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  productId = product.id;
  fake.put('uploads/e2e.jpg', await makeRotatedJpeg(), 'image/jpeg');

  // pg-boss в одноразовой БД: схема удалится вместе с ней. Без расписаний и обслуживания.
  boss = new PgBoss({
    connectionString: testDb.connectionString,
    schema: `pgboss_${randomUUID().replaceAll('-', '').slice(0, 8)}`,
    schedule: false,
    supervise: false,
  });
  boss.on('error', () => {});
  await boss.start();
  await registerImagesProcess(boss, {
    logger: pino({ level: 'silent' }),
    db: testDb.db,
    config: {
      databaseUrl: testDb.connectionString,
      logLevel: 'silent',
      healthFile: undefined,
      images: {
        s3: fake.config(),
        warmup: { imgcacheUrl: imgcache.url, imgproxy: TEST_IMGPROXY },
      },
    },
  });
}, 60_000);

afterAll(async () => {
  await boss?.stop({ graceful: false }).catch(() => {});
  await Promise.all([testDb?.destroy(), fake?.close(), imgcache?.close()]);
}, 60_000);

async function imageStatus(id: string): Promise<string | undefined> {
  const row = await testDb.db
    .selectFrom('product_images')
    .select('status')
    .where('id', '=', id)
    .executeTakeFirst();
  return row?.status;
}

describe('images.process через pg-boss', () => {
  it('настройки очереди: повторы с экспонентой, срок попытки', async () => {
    const info = await boss.getQueue(queue);
    expect(info).toMatchObject({
      retryLimit: IMAGES_PROCESS_QUEUE_OPTIONS.retryLimit,
      retryDelay: IMAGES_PROCESS_QUEUE_OPTIONS.retryDelay,
      retryBackoff: true,
      expireInSeconds: IMAGES_PROCESS_QUEUE_OPTIONS.expireInSeconds,
    });
  });

  it('задача в транзакции API → после COMMIT воркер обрабатывает фото', async () => {
    const jobs = pgBossCatalogJobs(boss);
    const imageId = await testDb.db.transaction().execute(async (trx) => {
      const image = await trx
        .insertInto('product_images')
        .values({ product_id: productId, upload_key: 'uploads/e2e.jpg' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await jobs.enqueueImage(trx, { target: 'product_image', image_id: image.id });
      return image.id;
    });

    await expect.poll(() => imageStatus(imageId), { timeout: 20_000, interval: 200 }).toBe('ready');
    const [job] = await boss.findJobs<{ image_id: string }>(queue, { data: { image_id: imageId } });
    expect(job?.retryLimit).toBe(IMAGES_PROCESS_QUEUE_OPTIONS.retryLimit);
    await expect
      .poll(async () => (await boss.findJobs(queue, { id: job?.id }))[0]?.state, {
        timeout: 10_000,
      })
      .toBe('completed');
    const [done] = await boss.findJobs(queue, { id: job?.id });
    expect(done?.output as ImagesProcessOutcome).toMatchObject({ status: 'ready', warmed: 8 });
    expect(imgcache.paths).toHaveLength(8);
  }, 40_000);

  it('исключение в транзакции — нет ни строки фото, ни задачи', async () => {
    const jobs = pgBossCatalogJobs(boss);
    let imageId = '';
    await expect(
      testDb.db.transaction().execute(async (trx) => {
        const image = await trx
          .insertInto('product_images')
          .values({ product_id: productId, upload_key: 'uploads/e2e.jpg' })
          .returning('id')
          .executeTakeFirstOrThrow();
        imageId = image.id;
        await jobs.enqueueImage(trx, { target: 'product_image', image_id: image.id });
        // Внутри транзакции задача уже видна…
        const inside = await boss.findJobs(queue, {
          data: { image_id: image.id },
          db: fromKysely(trx),
        });
        expect(inside).toHaveLength(1);
        throw new Error('правка каталога не удалась');
      }),
    ).rejects.toThrow('правка каталога не удалась');

    // …а после отката её нет, как и строки фото.
    expect(imageId).not.toBe('');
    expect(await imageStatus(imageId)).toBeUndefined();
    expect(await boss.findJobs(queue, { data: { image_id: imageId } })).toEqual([]);
  });
});
