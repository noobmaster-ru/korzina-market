import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { createS3Client } from '@tema/storage/s3';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  type ImportDeps,
  type ImportPhotos,
  loadImportPlan,
  publishImport,
} from '../../src/catalog/import/load.ts';
import type { ImportPlan, ImportProduct } from '../../src/catalog/import/sadovod.ts';
import { type CatalogWriter, createCatalogWriter } from '../../src/catalog/writer.ts';
import { type PgBossSender, pgBossCatalogJobs } from '../../src/catalog/writer-jobs.ts';
import { createLogCapture } from '../helpers.ts';

// Запись плана импорта через CatalogWriter на настоящем PostgreSQL и fake-S3 (@tema/storage):
// поставщики выключены, товары — черновики, фото — загрузка + images.process в одной
// транзакции с товаром; повторный запуск находит загруженное по external_ref; публикация —
// черновики с готовым фото. pg-boss — заглушка, как в writer.test.ts: «задача» пишется тем же
// исполнителем SQL в test_jobs.

let testDb: TestDatabase;
let s3: FakeS3;
let writer: CatalogWriter;
let deps: ImportDeps;
const files = new Map<string, Uint8Array>();
const photos: ImportPhotos = {
  size: async (path) => files.get(path)?.length ?? null,
  read: async (path) => {
    const bytes = files.get(path);
    if (bytes === undefined) throw new Error(`нет ${path}`);
    return bytes;
  },
};

const fakeBoss: PgBossSender = {
  async send(name, data, options) {
    const { rows } = await options.db.executeSql(
      'INSERT INTO test_jobs (name, data) VALUES ($1, $2::jsonb) RETURNING id::text',
      [name, JSON.stringify(data)],
    );
    return (rows[0] as { id: string }).id;
  },
};

const jpeg = (label: string) => new TextEncoder().encode(`jpeg:${label}`);

function product(ref: string, photoPaths: string[], title = `Товар ${ref}`): ImportProduct {
  return {
    externalRef: `sadovod:duhi_opt:${ref}`,
    title,
    description: `Описание ${ref}`,
    priceKopecks: 150_000,
    photos: photoPaths,
    rows: [2],
  };
}

function plan(products: ImportProduct[], chaika: ImportProduct[] = []): ImportPlan {
  return {
    source: 'sadovod',
    suppliers: [
      {
        externalRef: 'sadovod:duhi_opt',
        name: 'Духи Садовод',
        description: 'Садовод, корпус А, 2Г-54',
        telegram: '@duhi_opt',
        category: { root: 'Косметика и парфюмерия', sub: 'Парфюмерия' },
        products,
      },
      {
        externalRef: 'sadovod:chaika_sad',
        name: 'Чайка',
        description: null,
        telegram: '@chaika_sad',
        category: { root: 'Женщинам', sub: 'Нижнее белье' },
        products: chaika,
      },
    ],
    excluded: [],
    skipped: [],
    stats: { rows: 0, mergedRows: 0, multiPrice: 0, contactLinesRemoved: 0 },
  };
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  await sql`CREATE TABLE test_jobs (id serial PRIMARY KEY, name text NOT NULL, data jsonb NOT NULL)`.execute(
    testDb.db,
  );
  s3 = await createFakeS3();
  writer = createCatalogWriter({ db: testDb.db, jobs: pgBossCatalogJobs(fakeBoss) });
  deps = {
    db: testDb.db,
    writer,
    s3: createS3Client(s3.config()),
    photos,
    logger: createLogCapture().logger,
  };
  // Корневые категории — из сидов; «Нижнее белье» у «Женщинам» уже есть.
  const roots = await testDb.db
    .insertInto('categories')
    .values([
      { title: 'Женщинам', sort_order: 0 },
      { title: 'Косметика и парфюмерия', sort_order: 1 },
    ])
    .returning(['id', 'title'])
    .execute();
  const women = roots.find((row) => row.title === 'Женщинам');
  await testDb.db
    .insertInto('categories')
    .values({ parent_id: women?.id ?? null, title: 'Нижнее белье', sort_order: 0 })
    .execute();
});

afterAll(async () => {
  await testDb?.destroy();
  await s3?.close();
});

beforeEach(() => {
  files.clear();
  for (const name of ['101', '102', '90', '7', '8'])
    files.set(`supply_photos/${name}.jpg`, jpeg(name));
});

async function importedProducts() {
  return testDb.db
    .selectFrom('products as p')
    .innerJoin('categories as c', 'c.id', 'p.category_id')
    .select([
      'p.id',
      'p.external_ref',
      'p.status',
      'p.source',
      'p.price_rub',
      'c.title as category',
    ])
    .where('p.source', '=', 'import')
    .orderBy('p.external_ref')
    .execute();
}

describe('loadImportPlan', () => {
  it('сухой прогон: считает, но ничего не пишет ни в БД, ни в S3', async () => {
    const result = await loadImportPlan(
      deps,
      plan([product('101', ['supply_photos/101.jpg', 'supply_photos/102.jpg'])]),
      { dryRun: true },
    );
    expect(result).toMatchObject({
      dryRun: true,
      categoriesCreated: ['Косметика и парфюмерия / Парфюмерия'],
      suppliers: { created: 2, existing: 0 },
      products: { created: 1, existing: 0, failed: 0, deferred: 0 },
      photosUploaded: 0,
    });
    expect(await importedProducts()).toEqual([]);
    expect(
      await testDb.db.selectFrom('suppliers').select('id').where('source', '=', 'import').execute(),
    ).toEqual([]);
    expect(s3.keys()).toEqual([]);
  });

  it('запись: подкатегория, выключенные поставщики с Telegram, черновики, фото в S3 и images.process', async () => {
    const result = await loadImportPlan(
      deps,
      plan(
        [
          product('101', ['supply_photos/101.jpg', 'supply_photos/102.jpg']),
          product('90', ['supply_photos/90.jpg']),
        ],
        [product('7', ['supply_photos/7.jpg'])],
      ),
      { dryRun: false, concurrency: 2 },
    );
    expect(result).toMatchObject({
      categoriesCreated: ['Косметика и парфюмерия / Парфюмерия'],
      suppliers: { created: 2, existing: 0 },
      products: { created: 3, existing: 0, failed: 0 },
      photosUploaded: 4,
      failures: [],
    });

    const suppliers = await testDb.db
      .selectFrom('suppliers as s')
      .leftJoin('supplier_contacts as sc', 'sc.supplier_id', 's.id')
      .select(['s.name', 's.is_active', 's.external_ref', 's.description', 'sc.type', 'sc.value'])
      .where('s.source', '=', 'import')
      .orderBy('s.name')
      .execute();
    expect(suppliers).toEqual([
      {
        name: 'Духи Садовод',
        is_active: false,
        external_ref: 'sadovod:duhi_opt',
        description: 'Садовод, корпус А, 2Г-54',
        type: 'telegram',
        value: 'https://t.me/duhi_opt',
      },
      {
        name: 'Чайка',
        is_active: false,
        external_ref: 'sadovod:chaika_sad',
        description: null,
        type: 'telegram',
        value: 'https://t.me/chaika_sad',
      },
    ]);

    const products = await importedProducts();
    expect(
      products.map(({ external_ref, status, price_rub, category }) => [
        external_ref,
        status,
        Number(price_rub),
        category,
      ]),
    ).toEqual([
      ['sadovod:duhi_opt:101', 'draft', 150_000, 'Парфюмерия'],
      ['sadovod:duhi_opt:7', 'draft', 150_000, 'Нижнее белье'],
      ['sadovod:duhi_opt:90', 'draft', 150_000, 'Парфюмерия'],
    ]);

    // Фото — в порядке альбома; загрузки лежат в S3 под uploads/, задача на каждое фото.
    const album = products.find((row) => row.external_ref === 'sadovod:duhi_opt:101');
    const images = await testDb.db
      .selectFrom('product_images')
      .select(['id', 'upload_key', 'status', 'sort_order'])
      .where('product_id', '=', album?.id ?? '')
      .orderBy('sort_order')
      .execute();
    expect(images.map((image) => image.status)).toEqual(['pending', 'pending']);
    for (const [index, image] of images.entries()) {
      expect(image.upload_key).toMatch(/^uploads\/[0-9a-f-]{36}\.jpg$/);
      const object = s3.get(image.upload_key ?? '');
      expect(object?.contentType).toBe('image/jpeg');
      expect(new TextDecoder().decode(object?.body)).toBe(index === 0 ? 'jpeg:101' : 'jpeg:102');
    }
    const { rows: jobs } = await sql<{ image_id: string }>`
      SELECT data->>'image_id' AS image_id FROM test_jobs WHERE name = 'images.process'
    `.execute(testDb.db);
    expect(jobs.map((job) => job.image_id)).toEqual(
      expect.arrayContaining(images.map((image) => image.id)),
    );
    expect(jobs).toHaveLength(4);

    // Журнал — от имени системы.
    const audit = await testDb.db
      .selectFrom('audit_log')
      .select(['actor_id', 'entity'])
      .where('entity', '=', 'products')
      .execute();
    expect(audit.length).toBeGreaterThanOrEqual(3);
    expect(audit.every((entry) => entry.actor_id === null)).toBe(true);
  });

  it('повторный запуск находит загруженное по external_ref: без дублей и без новых загрузок', async () => {
    const keysBefore = s3.keys().length;
    const result = await loadImportPlan(
      deps,
      plan(
        [
          product('101', ['supply_photos/101.jpg', 'supply_photos/102.jpg']),
          product('90', ['supply_photos/90.jpg']),
        ],
        [product('7', ['supply_photos/7.jpg'])],
      ),
      { dryRun: false },
    );
    expect(result).toMatchObject({
      categoriesCreated: [],
      suppliers: { created: 0, existing: 2 },
      products: { created: 0, existing: 3, failed: 0 },
      photosUploaded: 0,
    });
    expect(await importedProducts()).toHaveLength(3);
    expect(s3.keys()).toHaveLength(keysBefore);
  });

  it('нет файла фото — товар в ошибках, его загрузки удалены; --limit откладывает остальное', async () => {
    const keysBefore = s3.keys().length;
    const result = await loadImportPlan(
      deps,
      plan([
        product('8', ['supply_photos/8.jpg', 'supply_photos/missing.jpg']),
        product('200', ['supply_photos/101.jpg']),
      ]),
      { dryRun: false, concurrency: 1, limit: 1 },
    );
    expect(result.products).toEqual({ created: 0, existing: 0, failed: 1, deferred: 1 });
    expect(result.failures).toEqual([
      { externalRef: 'sadovod:duhi_opt:8', reason: 'нет файла supply_photos/missing.jpg' },
    ]);
    // Первое фото успело загрузиться — и было удалено.
    expect(s3.keys()).toHaveLength(keysBefore);
    expect(await importedProducts()).toHaveLength(3);
  });
});

describe('publishImport', () => {
  it('черновики с готовым фото публикуются, их поставщики включаются; без готового фото — ждут', async () => {
    const products = await importedProducts();
    const ready = products.find((row) => row.external_ref === 'sadovod:duhi_opt:90');
    await testDb.db
      .updateTable('product_images')
      .set({
        status: 'ready',
        s3_key: 'products/ready.webp',
        width: 800,
        height: 800,
        thumbhash: Buffer.from([1, 2, 3]),
      })
      .where('product_id', '=', ready?.id ?? '')
      .execute();

    const result = await publishImport(deps, 'sadovod');
    expect(result).toEqual({ published: 1, withoutReadyPhoto: 2, suppliersActivated: 1 });
    const after = await importedProducts();
    expect(
      after.filter((row) => row.status === 'published').map((row) => row.external_ref),
    ).toEqual(['sadovod:duhi_opt:90']);
    const active = await testDb.db
      .selectFrom('suppliers')
      .select(['external_ref', 'is_active'])
      .where('source', '=', 'import')
      .orderBy('external_ref')
      .execute();
    expect(active).toEqual([
      { external_ref: 'sadovod:chaika_sad', is_active: false },
      { external_ref: 'sadovod:duhi_opt', is_active: true },
    ]);
    // Повтор: публиковать больше нечего.
    expect(await publishImport(deps, 'sadovod')).toEqual({
      published: 0,
      withoutReadyPhoto: 2,
      suppliersActivated: 0,
    });
  });
});
