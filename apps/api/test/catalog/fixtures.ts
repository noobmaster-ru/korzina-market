import { bearerAuthorization, bootstrapResponseSchema, tmaAuthorization } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { InjectOptions } from 'fastify';
import { sql } from 'kysely';
import { expect } from 'vitest';
import { randomTelegramUser, signUser, type TestContext } from '../helpers.ts';

// Общие куски тестов каталога: вход пользователя с доступом и без, запросы с Bearer,
// наполнение каталога.

export interface SignedIn {
  readonly token: string;
  readonly userId: string;
  readonly initData: string;
}

/** bootstrap нового пользователя; `access: true` — идёт триал (§8.1, этап 1 — только триал). */
export async function signIn(
  ctx: TestContext,
  { access = false }: { readonly access?: boolean } = {},
): Promise<SignedIn> {
  const initData = signUser(randomTelegramUser());
  const response = await ctx.app.inject({
    method: 'GET',
    url: '/api/v1/bootstrap',
    headers: { authorization: tmaAuthorization(initData) },
  });
  expect(response.statusCode).toBe(200);
  const body = bootstrapResponseSchema.parse(response.json());
  if (access) await grantTrial(ctx.db, body.user.id);
  return { token: body.session.token, userId: body.user.id, initData };
}

/** Триал со вчерашнего дня на 30 дней. */
export async function grantTrial(db: Database, userId: string): Promise<void> {
  await sql`
    UPDATE users SET trial_started_at = now() - interval '1 day',
      trial_ends_at = now() + interval '29 days'
    WHERE id = ${userId}
  `.execute(db);
}

/** Запрос Mini App с Bearer-токеном. */
export function call(
  ctx: TestContext,
  token: string,
  method: NonNullable<InjectOptions['method']>,
  url: string,
  options: { readonly body?: unknown; readonly headers?: Record<string, string> } = {},
) {
  return ctx.app.inject({
    method,
    url,
    headers: { authorization: bearerAuthorization(token), ...options.headers },
    ...(options.body === undefined ? {} : { payload: options.body as object }),
  });
}

/** Лимиты §6.4 поднимаем, чтобы длинные сценарии тестов в них не упирались. */
export async function relaxRateLimits(db: Database): Promise<void> {
  await db
    .updateTable('app_settings')
    .set({ rate_limit_per_min: 100_000, search_rate_limit_per_min: 100_000 })
    .execute();
}

export async function insertCategory(
  db: Database,
  title: string,
  parentId: string | null,
  options: {
    readonly sortOrder?: number;
    readonly isActive?: boolean;
    readonly image?: string;
  } = {},
): Promise<string> {
  const row = await db
    .insertInto('categories')
    .values({
      title,
      parent_id: parentId,
      sort_order: options.sortOrder ?? 0,
      is_active: options.isActive ?? true,
      image_key: options.image ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

export interface SupplierSeed {
  readonly name: string;
  readonly description?: string | null;
  readonly sortOrder?: number;
  readonly isActive?: boolean;
  /** «ТОП поставщики недели» [9453]. */
  readonly isTop?: boolean;
  readonly avatarKey?: string;
  readonly categoryIds?: readonly string[];
  readonly contacts?: readonly {
    readonly type: 'telegram' | 'website' | 'vk' | 'whatsapp' | 'max' | 'other';
    readonly value: string;
  }[];
}

/** ThumbHash для тестов: любые байты, в API уходят base64. */
export const THUMBHASH = Buffer.from([0x1f, 0x08, 0x0a, 0x0c, 0x80, 0x77, 0x78, 0x88]);

export async function insertSupplier(db: Database, seed: SupplierSeed): Promise<string> {
  const supplier = await db
    .insertInto('suppliers')
    .values({
      name: seed.name.normalize('NFC'),
      description: seed.description ?? null,
      sort_order: seed.sortOrder ?? 0,
      is_active: seed.isActive ?? true,
      is_top: seed.isTop ?? false,
      ...(seed.avatarKey === undefined
        ? {}
        : { avatar_key: seed.avatarKey, avatar_w: 47, avatar_h: 68, avatar_thumbhash: THUMBHASH }),
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  if (seed.categoryIds !== undefined && seed.categoryIds.length > 0) {
    await db
      .insertInto('supplier_categories')
      .values(seed.categoryIds.map((category_id) => ({ supplier_id: supplier.id, category_id })))
      .execute();
  }
  if (seed.contacts !== undefined && seed.contacts.length > 0) {
    await db
      .insertInto('supplier_contacts')
      .values(
        seed.contacts.map((contact, index) => ({
          supplier_id: supplier.id,
          type: contact.type,
          value: contact.value,
          sort_order: index,
        })),
      )
      .execute();
  }
  return supplier.id;
}

export interface ProductSeed {
  readonly title: string;
  readonly supplierId: string;
  readonly categoryId: string;
  readonly price: number;
  readonly oldPrice?: number | null;
  readonly isHot?: boolean;
  readonly description?: string | null;
  readonly status?: 'draft' | 'published' | 'archived';
  /** Явная дата публикации (иначе — now() триггером). */
  readonly publishedAt?: string;
  /** Ключи готовых фото по порядку. */
  readonly images?: readonly string[];
}

export async function insertProduct(db: Database, seed: ProductSeed): Promise<string> {
  const product = await db
    .insertInto('products')
    .values({
      title: seed.title,
      supplier_id: seed.supplierId,
      category_id: seed.categoryId,
      price_rub: seed.price,
      old_price_rub: seed.oldPrice ?? null,
      is_hot: seed.isHot ?? false,
      description: seed.description ?? null,
      status: seed.status ?? 'published',
      published_at: seed.publishedAt ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  if (seed.images !== undefined && seed.images.length > 0) {
    await db
      .insertInto('product_images')
      .values(
        seed.images.map((key, index) => ({
          product_id: product.id,
          s3_key: key,
          width: 900,
          height: 1100,
          thumbhash: THUMBHASH,
          status: 'ready' as const,
          sort_order: index,
        })),
      )
      .execute();
  }
  return product.id;
}

/** Текущая версия каталога. */
export async function catalogVersion(db: Database): Promise<number> {
  const row = await db
    .selectFrom('app_settings')
    .select('catalog_version')
    .executeTakeFirstOrThrow();
  return row.catalog_version;
}

/** Все страницы списка: идём по `next_cursor`, пока он есть. */
export async function collectPages<T>(
  fetchPage: (cursor: string | null) => Promise<{ items: T[]; next_cursor: string | null }>,
  maxPages = 50,
): Promise<{ items: T[]; pages: number }> {
  const items: T[] = [];
  let cursor: string | null = null;
  let pages = 0;
  do {
    const page = await fetchPage(cursor);
    items.push(...page.items);
    cursor = page.next_cursor;
    pages += 1;
  } while (cursor !== null && pages < maxPages);
  return { items, pages };
}

/** Параметры запроса в URL. */
export function withQuery(path: string, query: Record<string, string | number | undefined>) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) params.set(key, String(value));
  }
  const text = params.toString();
  return text === '' ? path : `${path}?${text}`;
}
