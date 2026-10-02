import { describe, expect, it } from 'vitest';
import { type CatalogBatch, planCatalogBatch } from '../../src/catalog/import/batch.ts';
import { prepareSadovodBatch } from '../../src/catalog/import/prepare-batch.ts';
import { packet, prepared } from './batch-fixtures.ts';

describe('пакет готовых изображений', () => {
  it('принимает WhatsApp без Telegram и явную цену 45 ₽; убирает контакты всех сетей из публичных полей', () => {
    const batch = packet(),
      p = batch.suppliers[0]?.products[0];
    if (!p) throw Error('fixture');
    p.description =
      'Хлопок\nWhatsApp: https://wa.me/79991234567\nVK: https://vk.com/shop\nMAX: https://max.ru/shop\nInstagram: instagram.com/shop\nИсточник: https://t.me/new_shop/1\nРазмеры: 42–48';
    const result = planCatalogBatch(batch);
    expect(result.plan.suppliers[0]?.contacts).toEqual([
      { type: 'whatsapp', value: 'https://wa.me/79991234567' },
    ]);
    expect(result.plan.suppliers[0]?.products[0]).toMatchObject({
      priceKopecks: 4500,
      description: 'Хлопок\nРазмеры: 42–48',
    });
    expect(result.plan.stats.contactLinesRemoved).toBe(5);
    expect(result.readyImages.size).toBe(2);
  });
  it('отклоняет uploads/, несоответствие SHA-256/формата, размеры и некорректный ThumbHash', () => {
    for (const change of [
      { key: 'uploads/source.jpg' },
      { sha256: '0'.repeat(64) },
      { contentType: 'image/png' },
      { width: 2049 },
      { thumbhash: 'bad' },
    ]) {
      const b = packet();
      Object.assign(b.suppliers[0]?.products[0]?.photos[0] ?? {}, change);
      expect(() => planCatalogBatch(b)).toThrow('неверный пакет');
    }
  });
  it('отклоняет повторный идентификатор, другую область источника и товар другого поставщика', () => {
    const repeated = packet();
    repeated.suppliers.push(
      structuredClone(repeated.suppliers[0]) as CatalogBatch['suppliers'][number],
    );
    expect(() => planCatalogBatch(repeated)).toThrow('повторный externalRef');
    const foreign = packet();
    if (foreign.suppliers[0]) foreign.suppliers[0].externalRef = 'other:new_shop';
    expect(() => planCatalogBatch(foreign)).toThrow('неверный или повторный');
    const product = packet();
    if (product.suppliers[0]?.products[0])
      product.suppliers[0].products[0].externalRef = 'sadovod:another_shop:1';
    expect(() => planCatalogBatch(product)).toThrow('не принадлежит');
  });
  it('не угадывает категорию и аккаунт MAX по телефону при подготовке; сохраняет источники отдельно', () => {
    const image = prepared('first'),
      avatar = prepared('avatar');
    const source = {
      suppliers: [
        {
          username: 'new_shop',
          name: 'Магазин',
          about: 'Садовод',
          contact: {
            entries: [
              { platform: 'WhatsApp', value: '+79991234567' },
              { platform: 'MAX', value: '+79991234567' },
            ],
          },
          avatar: { path: 'avatars/shop.jpg', sha256: 'source-avatar' },
          products: [
            {
              id: 1,
              title: 'Футболка',
              price: 45,
              description: 'Хлопок',
              date: '2026-10-02',
              source: 'https://t.me/new_shop/1',
              images: [{ path: 'supply_photos/shop/1.jpg', sha256: 'source' }],
            },
          ],
        },
        {
          username: 'unknown_shop',
          name: 'Не определено',
          about: '',
          contact: { entries: [] },
          avatar: { path: 'unused', sha256: 'unused' },
          products: [],
        },
      ],
    };
    const manifest = {
      bucket: 'tema-staging-images',
      prefix: 'images/',
      files: [
        { ...image, localPath: 'supply_photos/shop/1.jpg', sourceSha256: 'source' },
        { ...avatar, localPath: 'avatars/shop.jpg', sourceSha256: 'source-avatar' },
      ],
    };
    const result = prepareSadovodBatch(
      source,
      manifest,
      { new_shop: { root: 'Женщинам', sub: 'Одежда' }, unknown_shop: null },
      'fixture',
    );
    expect(result.batch.suppliers).toHaveLength(1);
    expect(result.report.excludedSuppliers[0]).toMatchObject({
      externalRef: 'sadovod:unknown_shop',
    });
    expect(result.report.excludedContacts[0]).toMatchObject({ platform: 'MAX' });
    expect(result.report.provenance[0]).toMatchObject({ source: 'https://t.me/new_shop/1' });
  });
});
