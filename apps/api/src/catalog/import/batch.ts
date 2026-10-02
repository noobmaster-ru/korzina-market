import {
  CONTACT_TYPES,
  findContactsInText,
  normalizeCatalogName,
  validateContact,
} from '@tema/domain';
import { z } from 'zod';
import { type PreparedImage, preparedImageSchema } from '../prepared-image.ts';
import { ImportFormatError, type ImportPlan } from './sadovod.ts';

const reference = z.string().trim().min(1).max(200);
const name = z.string().transform(normalizeCatalogName).pipe(z.string().min(1).max(200));
const contact = z
  .object({ type: z.enum(CONTACT_TYPES), value: z.string().min(1).max(2048) })
  .strict();
const product = z
  .object({
    externalRef: reference,
    title: z.string().min(1).max(300),
    description: z.string().max(10_000).nullable(),
    priceKopecks: z.int().min(1).max(20_000_000),
    photos: z.array(preparedImageSchema).min(1).max(50),
  })
  .strict();
export const catalogBatchSchema = z
  .object({
    schemaVersion: z.literal(1),
    source: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    batchId: z.string().min(1).max(100),
    bucket: z.string().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/),
    suppliers: z
      .array(
        z
          .object({
            externalRef: reference,
            name,
            description: z.string().max(5000).nullable(),
            contacts: z.array(contact).min(1).max(20),
            category: z.object({ root: name, sub: name }).strict(),
            avatar: preparedImageSchema.optional(),
            products: z.array(product).max(10_000),
          })
          .strict(),
      )
      .min(1)
      .max(1000),
  })
  .strict();
export type CatalogBatch = z.infer<typeof catalogBatchSchema>;

const SOCIAL_LINK =
  /(?:https?:\/\/)?(?:www\.)?(?:wa\.me|(?:api\.|chat\.)?whatsapp\.com|(?:m\.)?vk\.(?:com|ru)|(?:[\w-]+\.)?max\.ru|instagram\.com|instagr\.am|(?:www\.)?viber\.com|vb\.me)\/|viber:\/\//i;
/** Публичные поля не должны раскрывать контакты или ссылки на исходный Telegram-канал. */
export function batchTextWithoutContacts(
  value: string,
  contacts: readonly string[] = [],
): { text: string; removed: number } {
  let removed = 0;
  const text = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => {
      const blocked =
        findContactsInText(line).length > 0 ||
        SOCIAL_LINK.test(line) ||
        contacts.some((c) =>
          line.toLowerCase().includes(c.toLowerCase().replace(/^https?:\/\//, '')),
        );
      if (blocked) removed++;
      return !blocked;
    })
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: normalizeCatalogName(text), removed };
}

export function planCatalogBatch(input: unknown): {
  batch: CatalogBatch;
  plan: ImportPlan;
  readyImages: ReadonlyMap<string, PreparedImage>;
} {
  const parsed = catalogBatchSchema.safeParse(input);
  if (!parsed.success)
    throw new ImportFormatError(
      `неверный пакет партии: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  const batch = parsed.data,
    refs = new Set<string>(),
    readyImages = new Map<string, PreparedImage>();
  let rows = 0,
    contactLinesRemoved = 0;
  const checkRef = (ref: string) => {
    if (!ref.startsWith(`${batch.source}:`) || refs.has(ref))
      throw new ImportFormatError(`неверный или повторный externalRef: ${ref}`);
    refs.add(ref);
  };
  const addImage = (image: PreparedImage) => {
    const old = readyImages.get(image.key);
    if (old && JSON.stringify(old) !== JSON.stringify(image))
      throw new ImportFormatError(`разные метаданные одного S3-ключа: ${image.key}`);
    readyImages.set(image.key, image);
    return image.key;
  };
  const suppliers = batch.suppliers.map((supplier) => {
    checkRef(supplier.externalRef);
    const contacts = supplier.contacts.map((c) => {
      const result = validateContact(c.type, c.value);
      if (!result.ok)
        throw new ImportFormatError(`неверный контакт ${c.type}: ${supplier.externalRef}`);
      return { type: c.type, value: result.value };
    });
    if (findContactsInText(supplier.name).length || SOCIAL_LINK.test(supplier.name))
      throw new ImportFormatError(`контакт в имени поставщика: ${supplier.externalRef}`);
    const clean = (value: string) => {
      const result = batchTextWithoutContacts(
        value,
        contacts.map((c) => c.value),
      );
      contactLinesRemoved += result.removed;
      return result.text;
    };
    return {
      externalRef: supplier.externalRef,
      name: supplier.name,
      description: supplier.description === null ? null : clean(supplier.description) || null,
      contacts,
      telegram: contacts.find((c) => c.type === 'telegram')?.value ?? '',
      category: supplier.category,
      ...(supplier.avatar ? { avatar: addImage(supplier.avatar) } : {}),
      products: supplier.products.map((p) => {
        if (!p.externalRef.startsWith(`${supplier.externalRef}:`))
          throw new ImportFormatError(
            `externalRef товара не принадлежит поставщику: ${p.externalRef}`,
          );
        checkRef(p.externalRef);
        rows++;
        const title = clean(p.title);
        if (!title)
          throw new ImportFormatError(`пустое название после удаления контактов: ${p.externalRef}`);
        return {
          externalRef: p.externalRef,
          title,
          description: p.description === null ? null : clean(p.description) || null,
          priceKopecks: p.priceKopecks,
          photos: p.photos.map(addImage),
          rows: [],
        };
      }),
    };
  });
  return {
    batch,
    readyImages,
    plan: {
      source: batch.source,
      suppliers,
      excluded: [],
      skipped: [],
      stats: { rows, mergedRows: 0, multiPrice: 0, contactLinesRemoved },
    },
  };
}
