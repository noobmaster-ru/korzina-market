import { type ContactType, validateContact } from '@tema/domain';
import { z } from 'zod';
import { preparedImageSchema } from '../prepared-image.ts';
import { type CatalogBatch, planCatalogBatch } from './batch.ts';

const sourceImage = z.object({ path: z.string(), sha256: z.string() }).passthrough();
const collectedSchema = z
  .object({
    suppliers: z.array(
      z
        .object({
          username: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{3,31}$/),
          name: z.string(),
          about: z.string(),
          contact: z
            .object({
              entries: z.array(z.object({ platform: z.string(), value: z.string() }).passthrough()),
            })
            .passthrough(),
          avatar: sourceImage,
          products: z.array(
            z
              .object({
                id: z.int().positive(),
                title: z.string(),
                description: z.string(),
                price: z.number().positive(),
                source: z.string(),
                date: z.string(),
                images: z.array(sourceImage).min(1),
              })
              .passthrough(),
          ),
        })
        .passthrough(),
    ),
  })
  .passthrough();
const manifestSchema = z
  .object({
    bucket: z.string(),
    prefix: z.literal('images/'),
    files: z.array(z.object({ localPath: z.string(), sourceSha256: z.string() }).passthrough()),
  })
  .passthrough();
export const batchCategoriesSchema = z.record(
  z.string(),
  z
    .object({ root: z.string().min(1), sub: z.string().min(1) })
    .strict()
    .nullable(),
);
const PLATFORM: Readonly<Record<string, ContactType>> = {
  Telegram: 'telegram',
  WhatsApp: 'whatsapp',
  MAX: 'max',
  VK: 'vk',
  Instagram: 'other',
  Viber: 'other',
  Website: 'website',
};
const IMAGE_FIELDS = [
  'key',
  'sha256',
  'md5',
  'bytes',
  'contentType',
  'width',
  'height',
  'thumbhash',
] as const;
// Только прямо заявленная копия, а не любое упоминание бренда (PLAN §9).
const DECLARED_COPY =
  /(?:копи[яию]|реплик[аиуы]|подделк[аи])\s+(?:бренд|оригинал)|как\s+ор[и]?гинал\s+1\s*\/\s*1/iu;

export function prepareSadovodBatch(
  collectedInput: unknown,
  manifestInput: unknown,
  categoriesInput: unknown,
  batchId: string,
) {
  const collected = collectedSchema.parse(collectedInput),
    manifest = manifestSchema.parse(manifestInput);
  const categories = batchCategoriesSchema.parse(categoriesInput);
  const files = new Map(manifest.files.map((f) => [f.localPath, f]));
  if (files.size !== manifest.files.length)
    throw new Error('повторный локальный путь в манифесте изображений');
  const imageOf = (image: z.infer<typeof sourceImage>) => {
    const file = files.get(image.path);
    if (!file || file.sourceSha256 !== image.sha256)
      throw new Error(`фото отсутствует в манифесте этой партии: ${image.path}`);
    return preparedImageSchema.parse(Object.fromEntries(IMAGE_FIELDS.map((k) => [k, file[k]])));
  };
  const report = {
    batchId,
    excludedSuppliers: [] as { externalRef: string; reason: string; products: number }[],
    excludedContacts: [] as { externalRef: string; platform: string; reason: string }[],
    excludedProducts: [] as { externalRef: string; reason: string }[],
    provenance: [] as { externalRef: string; source: string; date: string }[],
  };
  const suppliers: CatalogBatch['suppliers'] = [];
  for (const supplier of collected.suppliers) {
    const externalRef = `sadovod:${supplier.username.toLowerCase()}`;
    const category = categories[supplier.username] ?? categories[supplier.username.toLowerCase()];
    if (!category) {
      report.excludedSuppliers.push({
        externalRef,
        reason: 'категория не определена; требуется проверка',
        products: supplier.products.length,
      });
      continue;
    }
    const contacts: CatalogBatch['suppliers'][number]['contacts'] = [];
    const seen = new Set<string>();
    for (const entry of supplier.contact.entries) {
      const type = PLATFORM[entry.platform],
        normalized = type === undefined ? null : validateContact(type, entry.value);
      if (!type || !normalized?.ok) {
        report.excludedContacts.push({
          externalRef,
          platform: entry.platform,
          reason: 'нет поддерживаемой ссылки; аккаунт по телефону не угадывается',
        });
        continue;
      }
      const key = `${type}:${normalized.value}`;
      if (!seen.has(key)) {
        contacts.push({ type, value: normalized.value });
        seen.add(key);
      }
    }
    if (!contacts.length) {
      report.excludedSuppliers.push({
        externalRef,
        reason: 'нет поддерживаемого опубликованного контакта',
        products: supplier.products.length,
      });
      continue;
    }
    const products: CatalogBatch['suppliers'][number]['products'] = [];
    for (const p of supplier.products) {
      const productRef = `${externalRef}:${p.id}`;
      if (DECLARED_COPY.test(p.description)) {
        report.excludedProducts.push({
          externalRef: productRef,
          reason: 'прямо заявленная копия бренда; правило PLAN §9',
        });
        continue;
      }
      report.provenance.push({ externalRef: productRef, source: p.source, date: p.date });
      products.push({
        externalRef: productRef,
        title: p.title,
        description: `${p.description}\n\nДата публикации: ${p.date.slice(0, 10)}`,
        priceKopecks: Math.round(p.price * 100),
        photos: p.images.map(imageOf),
      });
    }
    if (!products.length) {
      report.excludedSuppliers.push({
        externalRef,
        reason: 'нет подходящих товаров',
        products: supplier.products.length,
      });
      continue;
    }
    suppliers.push({
      externalRef,
      name: supplier.name,
      description: supplier.about || null,
      category,
      contacts,
      avatar: imageOf(supplier.avatar),
      products,
    });
  }
  const batch: CatalogBatch = {
    schemaVersion: 1,
    source: 'sadovod',
    batchId,
    bucket: manifest.bucket,
    suppliers,
  };
  const result = planCatalogBatch(batch);
  return {
    batch,
    report: {
      ...report,
      suppliers: suppliers.length,
      products: suppliers.reduce((n, s) => n + s.products.length, 0),
      images: result.readyImages.size,
      contactLinesRemoved: result.plan.stats.contactLinesRemoved,
    },
  };
}
