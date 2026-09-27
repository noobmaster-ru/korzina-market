import type { DB } from '@tema/db';
import { type Kysely, sql } from 'kysely';
import { badRequest } from './writer-errors.ts';

// Общие части CatalogWriter: журнал `audit_log` (§11), дифф правок, порядок `sort_order`.

/** Кто правит каталог. `adminId: null` — система (будущий импорт, воркер). */
export interface CatalogActor {
  /** `admin_users.id` из сессии админки. */
  readonly adminId: string | null;
  /** IP запроса админки → `audit_log.ip` (inet). */
  readonly ip?: string | null;
}

/** Значение поля в журнале: JSON без Date/Buffer (Date → ISO, Buffer → не пишем). */
type AuditValue =
  | string
  | number
  | boolean
  | null
  | readonly AuditValue[]
  | { [k: string]: AuditValue };

/** `{поле: [было, стало]}` — формат `audit_log.diff` для create/update/delete. */
export type AuditDiff = Record<string, readonly [AuditValue, AuditValue]>;

function auditValue(value: unknown): AuditValue {
  if (value === undefined || value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return null;
  if (Array.isArray(value)) return value.map(auditValue);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, auditValue(v)]));
  }
  return value as string | number | boolean;
}

/** JSON с отсортированными ключами: jsonb из БД хранит ключи в своём порядке. */
function canonicalJson(value: AuditValue): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, AuditValue>).sort(([a], [b]) =>
      a < b ? -1 : a > b ? 1 : 0,
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Равенство значений полей (Date — по времени, объекты и массивы — по содержимому). */
export const sameValue = (a: unknown, b: unknown): boolean =>
  canonicalJson(auditValue(a)) === canonicalJson(auditValue(b));

/** Изменённые поля: только те из `patch`, что отличаются от `before`. */
export function changedFields<T extends object>(before: T, patch: Partial<T>): Partial<T> {
  const changed: Partial<T> = {};
  for (const [field, value] of Object.entries(patch) as [keyof T, T[keyof T]][]) {
    if (value !== undefined && !sameValue(before[field], value)) changed[field] = value;
  }
  return changed;
}

/** Дифф `{поле: [было, стало]}` для изменённых полей. */
export function diffOf<T extends object>(before: Partial<T>, after: Partial<T>): AuditDiff {
  const diff: AuditDiff = {};
  for (const field of Object.keys(after) as (keyof T & string)[]) {
    diff[field] = [auditValue(before[field]), auditValue(after[field])];
  }
  return diff;
}

/** Снимок записи для create (`[null, значение]`) или delete (`[значение, null]`). */
export function snapshotDiff(
  row: Readonly<Record<string, unknown>>,
  fields: readonly string[],
  direction: 'create' | 'delete',
): AuditDiff {
  const diff: AuditDiff = {};
  for (const field of fields) {
    const value = auditValue(row[field]);
    diff[field] = direction === 'create' ? [null, value] : [value, null];
  }
  return diff;
}

export interface AuditEntry {
  /** create, update, delete, reorder, image_upload, image_remove… */
  readonly action: string;
  /** Таблица: categories, tiles, suppliers, products, product_images, faq_items. */
  readonly entity: string;
  readonly entityId: string | null;
  readonly diff: AuditDiff | Readonly<Record<string, AuditValue>> | null;
}

/** Запись в `audit_log` в той же транзакции, что и правка. */
export async function writeAudit(
  trx: Kysely<DB>,
  actor: CatalogActor,
  entry: AuditEntry,
): Promise<void> {
  await trx
    .insertInto('audit_log')
    .values({
      actor_id: actor.adminId,
      ip: actor.ip ?? null,
      action: entry.action,
      entity: entry.entity,
      entity_id: entry.entityId,
      // jsonb пишется строкой JSON (packages/db/src/json.ts).
      diff: entry.diff === null ? null : JSON.stringify(entry.diff),
    })
    .execute();
}

// ─── Порядок (sort_order) ──────────────────────────────────────────────────

/** Таблицы с `sort_order`, которые упорядочивает CatalogWriter. */
export type OrderedTable = 'categories' | 'tiles' | 'faq_items' | 'suppliers' | 'product_images';

/** Набор строк, внутри которого действует порядок. */
export interface OrderScope {
  readonly table: OrderedTable;
  /** Условие набора: подкатегории одного родителя, фото одного товара; `null` — вся таблица. */
  readonly where: ReturnType<typeof sql<boolean>> | null;
  /**
   * Порядок показа при равных `sort_order` — как в выдаче: у поставщиков имя (§19 п. 36),
   * у остальных — только id (uuidv7, то есть время создания).
   */
  readonly tieBreak?: 'name';
}

function scopeWhere(scope: OrderScope) {
  return scope.where ?? sql<boolean>`true`;
}

/** Следующий `sort_order` в наборе: новая запись встаёт в конец. */
export async function nextSortOrder(trx: Kysely<DB>, scope: OrderScope): Promise<number> {
  const { rows } = await sql<{ next: number }>`
    SELECT coalesce(max(sort_order), -1) + 1 AS next
    FROM ${sql.table(scope.table)}
    WHERE ${scopeWhere(scope)}
  `.execute(trx);
  return rows[0]?.next ?? 0;
}

/**
 * Новый порядок перетаскиванием (контракт `reorderBodySchema`): `ids` — в нужном порядке.
 * - `complete: true` (вложенные наборы: подкатегории одного родителя, фото товара, корневые
 *   категории) — нужны ВСЕ id набора, `sort_order` станет индексом;
 * - `complete: false` (плоские: плитки, FAQ, поставщики) — можно передать часть набора
 *   (например, страницу списка): переданные записи меняются местами между собой, остальные
 *   остаются на своих позициях. Весь набор перенумеровывается 0…n−1 в порядке показа.
 * Строки набора блокируются (FOR UPDATE) до конца транзакции. Возвращает, изменилось ли что-то.
 */
export async function applyOrder(
  trx: Kysely<DB>,
  scope: OrderScope,
  ids: readonly string[],
  options: { readonly complete: boolean },
): Promise<boolean> {
  if (new Set(ids).size !== ids.length) {
    throw badRequest('id в порядке повторяются', { ids: 'id повторяются' });
  }
  const tieBreak = scope.tieBreak === 'name' ? sql`, name` : sql``;
  const { rows } = await sql<{ id: string; sort_order: number }>`
    SELECT id, sort_order FROM ${sql.table(scope.table)}
    WHERE ${scopeWhere(scope)}
    ORDER BY sort_order ${tieBreak}, id
    FOR UPDATE
  `.execute(trx);

  const known = new Set(rows.map((row) => row.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length > 0) {
    throw badRequest('В порядке есть id не из этого набора', {
      ids: `не из этого набора: ${unknown.slice(0, 5).join(', ')}`,
    });
  }
  if (options.complete && ids.length !== rows.length) {
    throw badRequest('Нужно передать все id набора', {
      ids: `ожидается ${rows.length} id, передано ${ids.length}`,
    });
  }

  const moving = new Set(ids);
  const order = rows.map((row) => row.id);
  let k = 0;
  for (let position = 0; position < order.length; position++) {
    if (moving.has(order[position] as string)) order[position] = ids[k++] as string;
  }
  const current = new Map(rows.map((row) => [row.id, row.sort_order]));
  const updates = order
    .map((id, index) => ({ id, index }))
    .filter(({ id, index }) => current.get(id) !== index);
  if (updates.length === 0) return false;

  await sql`
    UPDATE ${sql.table(scope.table)} AS t
    SET sort_order = v.ord
    FROM (VALUES ${sql.join(updates.map(({ id, index }) => sql`(${id}::uuid, ${index}::int)`))})
      AS v(id, ord)
    WHERE t.id = v.id
  `.execute(trx);
  return true;
}
