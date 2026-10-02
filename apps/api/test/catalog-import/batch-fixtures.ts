import { createHash } from 'node:crypto';
import type { CatalogBatch } from '../../src/catalog/import/batch.ts';
import type { PreparedImage } from '../../src/catalog/prepared-image.ts';

export const prepared = (label: string): PreparedImage => {
  const sha256 = createHash('sha256').update(label).digest('hex');
  return {
    key: `images/${sha256}.jpg`,
    sha256,
    md5: createHash('md5').update(label).digest('hex'),
    bytes: Buffer.byteLength(label),
    contentType: 'image/jpeg',
    width: 20,
    height: 30,
    thumbhash: Buffer.alloc(23, 1).toString('base64'),
  };
};
export const packet = (): CatalogBatch => ({
  schemaVersion: 1,
  source: 'sadovod',
  batchId: 'fixture',
  bucket: 'tema-staging-images',
  suppliers: [
    {
      externalRef: 'sadovod:new_shop',
      name: 'Новый магазин',
      description: null,
      category: { root: 'Женщинам', sub: 'Одежда' },
      contacts: [{ type: 'whatsapp', value: '+79991234567' }],
      avatar: prepared('avatar'),
      products: [
        {
          externalRef: 'sadovod:new_shop:1',
          title: 'Футболка',
          description: 'Хлопок',
          priceKopecks: 4500,
          photos: [prepared('first')],
        },
      ],
    },
  ],
});
