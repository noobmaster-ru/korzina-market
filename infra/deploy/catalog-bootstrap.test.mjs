import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CATALOG_TABLES, prepareCatalogImport } from './catalog-bootstrap.mjs';

const category = (id, title, parent_id = null) => ({
  id,
  title,
  parent_id,
  image_key: null,
  image_upload_key: null,
  is_active: true,
  sort_order: 0,
  created_at: '2026-10-03T00:00:00Z',
  updated_at: '2026-10-03T00:00:00Z',
});
const tile = (id, target_id) => ({
  id,
  title: 'Женщинам',
  target_id,
  target_type: 'category',
  image_key: null,
  image_upload_key: null,
  sort_order: 0,
  created_at: '2026-10-03T00:00:00Z',
  updated_at: '2026-10-03T00:00:00Z',
});
function fixture() {
  const source = {
    format: 1,
    tables: Object.fromEntries(CATALOG_TABLES.map((table) => [table, []])),
  };
  source.tables.categories = [
    category('source-root', 'Женщинам'),
    category('source-child', 'Платья', 'source-root'),
    category('new-child', 'Обувь', 'source-root'),
  ];
  source.tables.tiles = [tile('source-tile', 'source-root')];
  source.tables.suppliers = [
    {
      id: 'supplier',
      name: 'Магазин',
      description: null,
      avatar_key: null,
      avatar_w: null,
      avatar_h: null,
      avatar_thumbhash: null,
      avatar_upload_key: null,
      is_active: true,
      is_top: false,
      sort_order: 0,
      source: 'import',
      external_ref: 'shop-1',
      created_at: '2026-10-03T00:00:00Z',
      updated_at: '2026-10-03T00:00:00Z',
    },
  ];
  source.tables.supplier_categories = [{ supplier_id: 'supplier', category_id: 'source-root' }];
  source.tables.products = [
    {
      id: 'product',
      supplier_id: 'supplier',
      category_id: 'source-child',
      title: 'Платье',
      description: null,
      price_rub: 1000,
      old_price_rub: null,
      is_hot: false,
      status: 'published',
      source: 'import',
      external_ref: 'item-1',
      published_at: '2026-10-03T00:00:00Z',
      created_at: '2026-10-03T00:00:00Z',
      updated_at: '2026-10-03T00:00:00Z',
    },
  ];
  source.tables.supplier_contacts = [
    {
      id: 'contact',
      supplier_id: 'supplier',
      type: 'telegram',
      value: '@supplier',
      sort_order: 0,
      created_at: '2026-10-03T00:00:00Z',
      updated_at: '2026-10-03T00:00:00Z',
    },
  ];
  source.tables.product_images = [
    {
      id: 'photo',
      product_id: 'product',
      upload_key: null,
      s3_key: 'images/photo.jpg',
      status: 'ready',
      sort_order: 0,
      width: 100,
      height: 100,
      thumbhash: '\\x0011',
      error: null,
      created_at: '2026-10-03T00:00:00Z',
      updated_at: '2026-10-03T00:00:00Z',
    },
  ];
  const target = {
    format: 1,
    tables: Object.fromEntries(CATALOG_TABLES.map((table) => [table, []])),
  };
  target.tables.categories = [
    category('prod-root', 'Женщинам'),
    category('prod-child', 'Платья', 'prod-root'),
  ];
  target.tables.tiles = [tile('prod-tile', 'prod-root')];
  return { source, target };
}

test('bootstrap preserves prod category/tile URLs and remaps all category relations', () => {
  const { source, target } = fixture();
  const before = JSON.stringify({ source, target });
  const result = prepareCatalogImport(source, target);
  assert.equal(result.tables.categories.find((row) => row.title === 'Женщинам').id, 'prod-root');
  assert.equal(result.tables.categories.find((row) => row.title === 'Платья').id, 'prod-child');
  assert.equal(
    result.tables.categories.find((row) => row.title === 'Обувь').parent_id,
    'prod-root',
  );
  assert.equal(result.tables.products[0].category_id, 'prod-child');
  assert.equal(result.tables.products[0].supplier_id, 'supplier');
  assert.equal(result.tables.supplier_categories[0].category_id, 'prod-root');
  assert.deepEqual(result.tables.tiles[0], tile('prod-tile', 'prod-root'));
  assert.equal(JSON.stringify({ source, target }), before);
});

test('bootstrap refuses existing products, suppliers, images, contacts and associations', () => {
  for (const table of [
    'products',
    'suppliers',
    'product_images',
    'supplier_contacts',
    'supplier_categories',
  ]) {
    const { source, target } = fixture();
    target.tables[table] = [{ ...source.tables[table][0] }];
    assert.throws(() => prepareCatalogImport(source, target), /bootstrap запрещён/);
  }
});

test('bootstrap rejects data outside the allowlist and unrecognized columns', () => {
  const { source, target } = fixture();
  source.tables.users = [];
  assert.throws(() => prepareCatalogImport(source, target), /семь таблиц/);
  delete source.tables.users;
  source.tables.products[0].user_id = 'must-not-copy';
  assert.throws(() => prepareCatalogImport(source, target), /поля products/);
});

test('bootstrap refuses custom prod categories/tiles and ambiguous names', () => {
  const { source, target } = fixture();
  target.tables.categories.push(category('custom', 'Собственная категория'));
  assert.throws(() => prepareCatalogImport(source, target), /собственная категория/);
  target.tables.categories.pop();
  target.tables.tiles[0].title = 'Правка администратора';
  assert.throws(() => prepareCatalogImport(source, target), /собственная плитка/);
  target.tables.tiles[0].title = 'Женщинам';
  source.tables.categories.push(category('duplicate', 'Женщинам'));
  assert.throws(() => prepareCatalogImport(source, target), /Неоднозначное/);
});

test('bootstrap refuses incomplete trees, missing category links and UUID collisions', () => {
  const { source, target } = fixture();
  source.tables.categories[2].parent_id = 'missing';
  assert.throws(() => prepareCatalogImport(source, target), /дерево/);
  source.tables.categories[2].parent_id = 'source-child';
  assert.throws(() => prepareCatalogImport(source, target), /двух уровней/);
  source.tables.categories[2].parent_id = 'source-root';
  source.tables.products[0].category_id = 'missing';
  assert.throws(() => prepareCatalogImport(source, target), /отсутствующую/);
  source.tables.products[0].category_id = 'source-child';
  source.tables.categories[2].id = 'prod-child';
  assert.throws(() => prepareCatalogImport(source, target), /Конфликт UUID/);
});
