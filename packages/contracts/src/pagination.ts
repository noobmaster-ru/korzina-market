import { z } from 'zod';

// Keyset-пагинация списков Mini App (§6.2: «keyset, не больше 30 записей на страницу»).
// Курсор непрозрачен для клиента: сервер кладёт в него значения ключа сортировки последней
// записи (например, [published_at, id]) и сам же их читает. Клиент только передаёт
// `next_cursor` из предыдущего ответа.

/** Максимум записей на страницу (§6.2). */
export const PAGE_SIZE_MAX = 30;

/**
 * Сортировки товаров [9320]: «Новинки» (`new`, по `published_at`), «Дешевле», «Дороже».
 * По умолчанию `new` (§19 п. 35). Где сортировка есть в UI: подкатегория, «Акции», избранные
 * товары; где нет — избранные поставщики, страница поставщика, поиск (§6.2).
 */
export const PRODUCT_SORTS = ['new', 'price_asc', 'price_desc'] as const;
export const productSortSchema = z.enum(PRODUCT_SORTS);
export type ProductSort = z.infer<typeof productSortSchema>;

/** base64url без «=», до 512 символов. */
export const cursorSchema = z
  .string()
  .min(1)
  .max(512)
  .regex(/^[A-Za-z0-9_-]+$/);

/** `?limit=` — 1…30, по умолчанию 30. Только для querystring (coerce). */
export const pageLimitSchema = z.coerce
  .number()
  .int()
  .min(1)
  .max(PAGE_SIZE_MAX)
  .default(PAGE_SIZE_MAX);

/** Общие параметры страницы: `?cursor=&limit=`. */
export const pageQuerySchema = z.object({
  cursor: cursorSchema.optional(),
  limit: pageLimitSchema,
});

/** Страница списка: записи и курсор следующей (`null` — это последняя). */
export function pageSchema<T extends z.ZodType>(item: T) {
  return z.object({
    items: z.array(item).max(PAGE_SIZE_MAX),
    next_cursor: cursorSchema.nullable(),
  });
}

/** Значение в курсоре: даты — ISO-строкой, суммы и ранги — числом, id — строкой. */
export type CursorValue = string | number | boolean | null;

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array {
  const base64 = text.replaceAll('-', '+').replaceAll('_', '/');
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function isCursorValue(value: unknown): value is CursorValue {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

/** Курсор из значений ключа сортировки: base64url(JSON). Работает и в браузере, и в Node. */
export function encodeCursor(values: readonly CursorValue[]): string {
  return toBase64Url(new TextEncoder().encode(JSON.stringify(values)));
}

/**
 * Значения из курсора или `null`, если курсор битый (не base64url, не JSON, не массив
 * примитивов). Сервер отвечает на `null` 400 `bad_request`; проверку числа и типов значений
 * под свою сортировку делает маршрут.
 */
export function decodeCursor(cursor: string): CursorValue[] | null {
  if (!cursorSchema.safeParse(cursor).success) return null;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(cursor));
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed) || !parsed.every(isCursorValue)) return null;
    return parsed;
  } catch {
    return null;
  }
}
