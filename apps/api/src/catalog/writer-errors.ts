import type { ErrorCode } from '@tema/contracts';
import type { z } from 'zod';
import { ApiError } from '../errors.ts';

// Ошибки CatalogWriter (PLAN §9 «Задел под импорт», §11): тот же `ApiError` (код → HTTP-статус
// из контракта), плюс `fields` — ошибки полей формы админки (`errorResponseSchema.error.fields`,
// имя поля в snake_case, вложенные — через точку: `contacts.0.value`).

export type CatalogWriteErrorCode = Extract<ErrorCode, 'bad_request' | 'not_found' | 'conflict'>;

export class CatalogWriteError extends ApiError {
  readonly fields: Readonly<Record<string, string>> | undefined;

  constructor(
    code: CatalogWriteErrorCode,
    message: string,
    fields?: Readonly<Record<string, string>>,
  ) {
    super(code, message);
    this.fields = fields;
  }
}

export const badRequest = (message: string, fields?: Readonly<Record<string, string>>) =>
  new CatalogWriteError('bad_request', message, fields);

export const notFound = (entity: string, id: string) =>
  new CatalogWriteError('not_found', `${entity} ${id} не найден(а)`);

export const conflict = (message: string, fields?: Readonly<Record<string, string>>) =>
  new CatalogWriteError('conflict', message, fields);

/** Ошибки zod → `fields` (первая ошибка на поле). */
export function fieldsFromZod(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const path = issue.path.map(String).join('.') || '_';
    fields[path] ??= issue.message;
  }
  return fields;
}

/** Разбор входа контрактной схемой: ошибка — 400 с `fields`. */
export function parseInput<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    throw badRequest('Данные не прошли проверку', fieldsFromZod(parsed.error));
  }
  return parsed.data;
}

// ─── Ошибки PostgreSQL → ответы API ────────────────────────────────────────

interface PgError {
  readonly code: string;
  readonly constraint?: string;
  readonly table?: string;
  readonly detail?: string;
  readonly message: string;
}

function isPgError(error: unknown): error is PgError {
  if (!(error instanceof Error)) return false;
  const code: unknown = (error as { code?: unknown }).code;
  return typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code);
}

/**
 * Имя ограничения → поле формы. Ограничения и триггеры — миграции 20260927100000_catalog и
 * 20260927100200_tiles_target_root (у триггеров SQLSTATE 23514 и `CONSTRAINT = …`).
 * Операция может переопределить поле (`CatalogErrorContext.fields`): например,
 * `supplier_categories_root_check` у правки категории относится к `parent_id`, а у поставщика —
 * к `category_ids`.
 */
const CONSTRAINT_FIELDS: Readonly<Record<string, string>> = {
  categories_title_check: 'title',
  categories_parent_check: 'parent_id',
  categories_depth_check: 'parent_id',
  categories_parent_id_fkey: 'parent_id',
  supplier_categories_root_check: 'category_ids',
  supplier_categories_category_id_fkey: 'category_ids',
  tiles_title_check: 'title',
  tiles_target_type_check: 'target_type',
  tiles_target_check: 'target_id',
  tiles_target_id_fkey: 'target_id',
  // Триггеры 20260927100200: плитка — только на корневую; у правки категории поле — parent_id.
  tiles_target_root_check: 'target_id',
  suppliers_name_check: 'name',
  suppliers_source_check: 'source',
  suppliers_avatar_check: 'avatar',
  supplier_contacts_type_check: 'contacts',
  supplier_contacts_value_check: 'contacts',
  products_title_check: 'title',
  products_price_check: 'price_rub',
  products_old_price_check: 'old_price_rub',
  products_status_check: 'status',
  products_source_check: 'source',
  products_published_at_check: 'status',
  products_category_check: 'category_id',
  products_category_id_fkey: 'category_id',
  products_supplier_id_fkey: 'supplier_id',
  product_images_product_id_fkey: 'product_id',
  faq_items_question_check: 'question',
  faq_items_answer_blocks_check: 'answer_blocks',
};

/** Понятный текст для CHECK-ограничений (у триггеров текст уже по-русски). */
const CONSTRAINT_MESSAGES: Readonly<Record<string, string>> = {
  products_old_price_check: 'старая цена должна быть больше цены',
  products_price_check: 'цена не может быть отрицательной',
  suppliers_name_check: 'имя пустое или не в NFC',
  tiles_target_check: 'target_id задаётся только для target_type = category',
  categories_parent_check: 'категория не может быть своим родителем',
};

const TABLE_TITLES: Readonly<Record<string, string>> = {
  products: 'товары',
  categories: 'подкатегории',
  tiles: 'плитки',
  supplier_categories: 'поставщики',
  product_images: 'фото',
};

export interface CatalogErrorContext {
  /** Переопределение «ограничение → поле» для конкретной операции. */
  readonly fields?: Readonly<Record<string, string>>;
}

/**
 * Ошибка БД → `CatalogWriteError`, если это нарушение целостности; иначе `undefined`
 * (ошибка уходит дальше как 500).
 * - 23514 (CHECK и триггеры дерева) → 400 с полем;
 * - 23503 при вставке/правке (нет связанной записи) → 400 с полем; при удалении
 *   («is still referenced») → 409;
 * - 23505 (уникальность) → 409;
 * - 22P02/22003 (формат, переполнение) → 400.
 */
export function mapDbError(
  error: unknown,
  context: CatalogErrorContext = {},
): CatalogWriteError | undefined {
  if (!isPgError(error)) return undefined;
  const constraint = error.constraint ?? '';
  const field = context.fields?.[constraint] ?? CONSTRAINT_FIELDS[constraint];
  const withField = (message: string) => (field ? { [field]: message } : undefined);

  switch (error.code) {
    case '23514': {
      // Текст триггеров — по-русски и без данных пользователей (миграция каталога); у обычных
      // CHECK текст PostgreSQL английский и с именем таблицы — заменяем своим.
      const message =
        CONSTRAINT_MESSAGES[constraint] ??
        (error.message.startsWith('new row') ? 'нарушено ограничение данных' : error.message);
      return badRequest(message, withField(message));
    }
    case '23503': {
      if (error.detail?.includes('is still referenced')) {
        const table = /from table "([^"]+)"/.exec(error.detail)?.[1] ?? '';
        return conflict(`Есть связанные записи: ${TABLE_TITLES[table] ?? table}`);
      }
      return badRequest('Связанная запись не найдена', withField('не найдено'));
    }
    case '23505':
      return conflict('Такая запись уже есть', withField('уже есть'));
    case '22P02':
    case '22003':
      return badRequest('Неверный формат значения', withField('неверный формат'));
    default:
      return undefined;
  }
}
