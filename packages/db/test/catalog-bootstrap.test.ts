import pg from 'pg';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { bootstrapCatalog, exportCatalog } from '../../../infra/deploy/catalog-bootstrap.mjs';
import { seedCatalog } from '../src/seeds/catalog.ts';
import { createTestDatabase, type TestDatabase } from '../src/testing.ts';

let sourceDb: TestDatabase;
let targetDb: TestDatabase;
let source: pg.Client;
let target: pg.Client;
let prodRoot: string;
let prodUser: unknown;
let version: bigint;

beforeAll(async () => {
  sourceDb = await createTestDatabase();
  targetDb = await createTestDatabase();
  source = new pg.Client({ connectionString: sourceDb.connectionString });
  target = new pg.Client({ connectionString: targetDb.connectionString });
  await source.connect();
  await target.connect();
});
afterAll(async () => {
  await source?.end();
  await target?.end();
  await sourceDb?.destroy();
  await targetDb?.destroy();
});
beforeEach(async () => {
  for (const client of [source, target])
    await client.query('TRUNCATE tiles,categories,suppliers,users,audit_log CASCADE');
  await seedCatalog(sourceDb.db);
  await seedCatalog(targetDb.db);
  const sourceRoot = (
    await source.query("SELECT id FROM categories WHERE title='Мужчинам' AND parent_id IS NULL")
  ).rows[0].id;
  prodRoot = (
    await target.query("SELECT id FROM categories WHERE title='Мужчинам' AND parent_id IS NULL")
  ).rows[0].id;
  const category = (
    await source.query(
      "INSERT INTO categories (title,parent_id) VALUES ('Куртки',$1) RETURNING id",
      [sourceRoot],
    )
  ).rows[0].id;
  const supplier = (
    await source.query("INSERT INTO suppliers (name) VALUES ('Магазин Садовод') RETURNING id")
  ).rows[0].id;
  await source.query('INSERT INTO supplier_categories (supplier_id,category_id) VALUES ($1,$2)', [
    supplier,
    sourceRoot,
  ]);
  await source.query(
    "INSERT INTO supplier_contacts (supplier_id,type,value) VALUES ($1,'telegram','@supplier')",
    [supplier],
  );
  const product = (
    await source.query(
      "INSERT INTO products (supplier_id,category_id,title,price_rub,status) VALUES ($1,$2,'Куртка мужская',100000,'published') RETURNING id",
      [supplier, category],
    )
  ).rows[0].id;
  await source.query(
    "INSERT INTO product_images (product_id,s3_key,upload_key,status,width,height,thumbhash) VALUES ($1,$2,$3,'ready',800,1200,$4)",
    [
      product,
      `images/${'a'.repeat(64)}.jpg`,
      `uploads/${'b'.repeat(64)}.jpg`,
      Buffer.from([0, 12, 34, 255]),
    ],
  );
  await target.query('INSERT INTO users DEFAULT VALUES');
  prodUser = (await target.query('SELECT to_jsonb(u) data FROM users u')).rows;
  version = BigInt(
    (await target.query('SELECT catalog_version FROM app_settings')).rows[0].catalog_version,
  );
});

it('dry run does not write catalog, users, audit or cache version', async () => {
  const result = await bootstrapCatalog(target, await exportCatalog(source));
  expect(result).toMatchObject({
    applied: false,
    counts: { products: 1, suppliers: 1, categories: 20 },
  });
  expect((await target.query('SELECT count(*)::int n FROM products')).rows[0].n).toBe(0);
  expect(
    BigInt(
      (await target.query('SELECT catalog_version FROM app_settings')).rows[0].catalog_version,
    ),
  ).toBe(version);
  expect((await target.query('SELECT to_jsonb(u) data FROM users u')).rows).toEqual(prodUser);
  expect((await target.query('SELECT count(*)::int n FROM audit_log')).rows[0].n).toBe(0);
});

it('transaction preserves prod users/seed URLs, transfers bytea and rebuilds FTS with one cache bump', async () => {
  const snapshot = await exportCatalog(source);
  const result = await bootstrapCatalog(target, snapshot, { apply: true });
  expect(result.applied).toBe(true);
  expect(BigInt(result.catalogVersion ?? '0')).toBe(version + 1n);
  expect(result.protectedTablesVerified).toBeGreaterThan(20);
  expect(
    (await target.query("SELECT id FROM categories WHERE title='Мужчинам' AND parent_id IS NULL"))
      .rows[0].id,
  ).toBe(prodRoot);
  expect(
    (await target.query("SELECT parent_id FROM categories WHERE title='Куртки'")).rows[0].parent_id,
  ).toBe(prodRoot);
  expect((await target.query('SELECT to_jsonb(u) data FROM users u')).rows).toEqual(prodUser);
  expect((await target.query('SELECT thumbhash FROM product_images')).rows[0].thumbhash).toEqual(
    Buffer.from([0, 12, 34, 255]),
  );
  expect(
    (
      await target.query(
        "SELECT count(*)::int n FROM products WHERE search_tsv @@ plainto_tsquery('ru','куртка') AND supplier_tsv @@ plainto_tsquery('ru','садовод')",
      )
    ).rows[0].n,
  ).toBe(1);
  expect(
    (await target.query("SELECT count(*)::int n FROM audit_log WHERE action='catalog_bootstrap'"))
      .rows[0].n,
  ).toBe(1);
  await expect(bootstrapCatalog(target, snapshot, { apply: true })).rejects.toThrow(
    'bootstrap запрещён',
  );
  expect((await target.query('SELECT count(*)::int n FROM products')).rows[0].n).toBe(1);
});

it('invalid product rolls back categories, suppliers, audit and cache version together', async () => {
  const snapshot = await exportCatalog(source);
  const product = snapshot.tables.products[0];
  if (!product) throw new Error('Нет тестового товара');
  product.price_rub = -1;
  await expect(bootstrapCatalog(target, snapshot, { apply: true })).rejects.toMatchObject({
    code: '23514',
  });
  expect((await target.query('SELECT count(*)::int n FROM suppliers')).rows[0].n).toBe(0);
  expect((await target.query('SELECT count(*)::int n FROM categories')).rows[0].n).toBe(19);
  expect((await target.query('SELECT count(*)::int n FROM audit_log')).rows[0].n).toBe(0);
  expect(
    BigInt(
      (await target.query('SELECT catalog_version FROM app_settings')).rows[0].catalog_version,
    ),
  ).toBe(version);
  expect((await target.query('SELECT to_jsonb(u) data FROM users u')).rows).toEqual(prodUser);
});
