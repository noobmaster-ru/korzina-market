import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createS3Client } from '@tema/storage/s3';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CatalogBatch, planCatalogBatch } from '../../src/catalog/import/batch.ts';
import { loadImportPlan, publishImport } from '../../src/catalog/import/load.ts';
import { createCatalogWriter } from '../../src/catalog/writer.ts';
import { type PgBossSender, pgBossCatalogJobs } from '../../src/catalog/writer-jobs.ts';
import { createLogCapture } from '../helpers.ts';
import { packet, prepared } from './batch-fixtures.ts';

let db: TestDatabase, fake: FakeS3;
const boss: PgBossSender = {
  async send(name, data, options) {
    const { rows } = await options.db.executeSql(
      'INSERT INTO test_jobs (name,data) VALUES ($1,$2::jsonb) RETURNING id::text',
      [name, JSON.stringify(data)],
    );
    return (rows[0] as { id: string }).id;
  },
};
const writer = () => createCatalogWriter({ db: db.db, jobs: pgBossCatalogJobs(boss) });
const s3 = () => createS3Client(fake.config());
const photos = {
  size: async () => {
    throw Error('локальные фото не должны читаться');
  },
  read: async () => {
    throw Error('локальные фото не должны читаться');
  },
};
const load = (batch: CatalogBatch, dryRun = false) => {
  const input = planCatalogBatch(batch);
  return loadImportPlan(
    {
      db: db.db,
      writer: writer(),
      s3: s3(),
      photos,
      readyImages: input.readyImages,
      logger: createLogCapture().logger,
    },
    input.plan,
    { dryRun },
  );
};
beforeAll(async () => {
  db = await createTestDatabase();
  fake = await createFakeS3();
  await sql`CREATE TABLE test_jobs(id serial PRIMARY KEY,name text,data jsonb)`.execute(db.db);
  await db.db.insertInto('categories').values({ title: 'Женщинам' }).execute();
});
afterAll(async () => {
  await fake?.close();
  await db?.destroy();
});
beforeEach(async () => {
  await db.db.deleteFrom('products').execute();
  await db.db.deleteFrom('suppliers').execute();
  await db.db.deleteFrom('categories').where('parent_id', 'is not', null).execute();
  await sql`DELETE FROM test_jobs`.execute(db.db);
  for (const label of ['first', 'second', 'avatar', 'other-avatar'])
    await s3().putObject(prepared(label).key, label, { contentType: 'image/jpeg' });
});

describe('импорт готовых images/ на PostgreSQL', () => {
  it('откатывает товар вместе с фото при ошибке записи, не удаляя общий объект S3', async () => {
    const w = writer();
    const transaction = w.transaction.bind(w);
    vi.spyOn(w, 'transaction').mockImplementation((fn) =>
      transaction(async (tx) => {
        vi.spyOn(tx, 'addReadyProductImage').mockImplementation(async () => {
          throw new Error('сбой записи фото');
        });
        return fn(tx);
      }),
    );
    const input = planCatalogBatch(packet());
    const result = await loadImportPlan(
      {
        db: db.db,
        writer: w,
        s3: s3(),
        photos,
        readyImages: input.readyImages,
        logger: createLogCapture().logger,
      },
      input.plan,
      { dryRun: false },
    );
    expect(result).toMatchObject({ products: { created: 0, failed: 1 }, photosAttached: 0 });
    expect(await db.db.selectFrom('products').selectAll().execute()).toEqual([]);
    expect(await db.db.selectFrom('product_images').selectAll().execute()).toEqual([]);
    expect(await s3().headObject(prepared('first').key)).not.toBeNull();
  });
  it('сухой прогон считает связи, не создавая категории/поставщиков/товары/задачи', async () => {
    expect(await load(packet(), true)).toMatchObject({
      products: { created: 1, failed: 0 },
      photosAttached: 1,
      avatarsAttached: 1,
      photosUploaded: 0,
    });
    expect(await db.db.selectFrom('suppliers').selectAll().execute()).toEqual([]);
    expect(await db.db.selectFrom('products').selectAll().execute()).toEqual([]);
    expect(await db.db.selectFrom('categories').selectAll().execute()).toHaveLength(1);
    expect(
      (await sql<{ n: number }>`SELECT count(*)::int AS n FROM test_jobs`.execute(db.db)).rows[0]
        ?.n,
    ).toBe(0);
  });
  it('создаёт ready-фото/аватар и WhatsApp без Telegram; повтор не создаёт фото и не перезаписывает модерацию', async () => {
    const first = await load(packet());
    expect(first).toMatchObject({
      photosAttached: 1,
      avatarsAttached: 1,
      photosUploaded: 0,
      products: { created: 1, failed: 0 },
    });
    const supplier = await db.db.selectFrom('suppliers').selectAll().executeTakeFirstOrThrow();
    expect(supplier.is_active).toBe(false);
    expect(supplier.avatar_key).toBe(prepared('avatar').key);
    expect(await db.db.selectFrom('supplier_contacts').select(['type', 'value']).execute()).toEqual(
      [{ type: 'whatsapp', value: 'https://wa.me/79991234567' }],
    );
    const product = await db.db.selectFrom('products').selectAll().executeTakeFirstOrThrow();
    expect(product.status).toBe('draft');
    const image = await db.db.selectFrom('product_images').selectAll().executeTakeFirstOrThrow();
    expect(image).toMatchObject({
      s3_key: prepared('first').key,
      upload_key: null,
      status: 'ready',
      width: 20,
      height: 30,
    });
    expect(image.thumbhash).toEqual(Buffer.from(prepared('first').thumbhash, 'base64'));
    await writer().updateProduct({ adminId: null }, product.id, {
      title: 'Правка модератора',
      price_rub: 9900,
      status: 'archived',
    });
    const update = packet();
    update.suppliers[0]?.products[0]?.photos.push(prepared('second'));
    if (update.suppliers[0]) update.suppliers[0].avatar = prepared('other-avatar');
    expect(await load(update)).toMatchObject({
      products: { created: 0, existing: 1, failed: 0 },
      photosAttached: 1,
      avatarsAttached: 0,
    });
    expect(
      await db.db
        .selectFrom('products')
        .select(['title', 'price_rub', 'status'])
        .executeTakeFirstOrThrow(),
    ).toEqual({ title: 'Правка модератора', price_rub: 9900, status: 'archived' });
    expect(await db.db.selectFrom('product_images').select('id').execute()).toHaveLength(2);
    expect(await load(update)).toMatchObject({
      photosAttached: 0,
      avatarsAttached: 0,
      photosUploaded: 0,
    });
    expect(
      (await sql<{ n: number }>`SELECT count(*)::int AS n FROM test_jobs`.execute(db.db)).rows[0]
        ?.n,
    ).toBe(0);
    expect(
      (await db.db.selectFrom('suppliers').select('avatar_key').executeTakeFirstOrThrow())
        .avatar_key,
    ).toBe(prepared('avatar').key);
  });
  it('отсутствие или неправильный MD5 фото останавливает весь импорт до записи', async () => {
    await s3().deleteObject(prepared('first').key);
    await expect(load(packet())).rejects.toThrow('готовое фото отсутствует');
    expect(await db.db.selectFrom('suppliers').selectAll().execute()).toEqual([]);
    await s3().putObject(prepared('first').key, 'changed', { contentType: 'image/jpeg' });
    await expect(load(packet(), true)).rejects.toThrow('не совпадает');
    expect(await db.db.selectFrom('categories').selectAll().execute()).toHaveLength(1);
  });
  it('сериализует добавление одного фото и публикует только externalRef выбранной партии', async () => {
    await load(packet());
    const product = await db.db.selectFrom('products').selectAll().executeTakeFirstOrThrow();
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        writer().addReadyProductImage({ adminId: null }, product.id, prepared('second')),
      ),
    );
    expect(results.filter((r) => r.created)).toHaveLength(1);
    const extra = packet();
    if (extra.suppliers[0]?.products[0])
      extra.suppliers[0].products[0].externalRef = 'sadovod:new_shop:2';
    await load(extra);
    expect(
      await publishImport(
        { db: db.db, writer: writer(), logger: createLogCapture().logger },
        'sadovod',
        ['sadovod:new_shop:1'],
      ),
    ).toMatchObject({ published: 1, suppliersActivated: 1 });
    const statuses = await db.db
      .selectFrom('products')
      .select(['external_ref', 'status'])
      .orderBy('external_ref')
      .execute();
    expect(statuses).toEqual([
      { external_ref: 'sadovod:new_shop:1', status: 'published' },
      { external_ref: 'sadovod:new_shop:2', status: 'draft' },
    ]);
  });
});
