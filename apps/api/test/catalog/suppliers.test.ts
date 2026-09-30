import {
  paymentRequiredResponseSchema,
  productPageSchema,
  supplierContactsResponseSchema,
  supplierPageSchema,
  supplierSchema,
  topSuppliersResponseSchema,
} from '@tema/contracts';
import { createImgproxySigner } from '@tema/storage';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, TEST_IMGPROXY, type TestContext } from '../helpers.ts';
import {
  call,
  collectPages,
  insertCategory,
  insertProduct,
  insertSupplier,
  relaxRateLimits,
  type SignedIn,
  signIn,
  THUMBHASH,
  withQuery,
} from './fixtures.ts';

// Поставщики [9314–9317], контакты [9303] и «ТОП поставщики недели» [9453] (§6.2): только с
// доступом; фильтр по корневым категориям с логикой ИЛИ (§19 п. 34), порядок sort_order → имя
// (§19 п. 36), журнал открытия контактов (§6.4).

let ctx: TestContext;
let subscriber: SignedIn;
let guest: SignedIn;
const ids: Record<string, string> = {};
const signer = createImgproxySigner(TEST_IMGPROXY);

beforeAll(async () => {
  ctx = await createTestContext();
  await relaxRateLimits(ctx.db);
  const db = ctx.db;
  ids.women = await insertCategory(db, 'Женщинам', null);
  ids.men = await insertCategory(db, 'Мужчинам', null);
  ids.kids = await insertCategory(db, 'Детям', null);
  ids.dresses = await insertCategory(db, 'Платья', ids.women);

  // Порядок списка: sort_order, затем имя (не по алфавиту в целом, §19 п. 36).
  ids.zeta = await insertSupplier(db, {
    name: 'Зета',
    sortOrder: 0,
    categoryIds: [ids.women],
    description: 'Платья и юбки',
    avatarKey: 'suppliers/zeta.png',
    contacts: [
      { type: 'telegram', value: 'https://t.me/zeta_shop' },
      { type: 'website', value: 'https://zeta.example' },
    ],
  });
  ids.alpha = await insertSupplier(db, {
    name: 'Альфа',
    sortOrder: 0,
    categoryIds: [ids.women, ids.men],
  });
  ids.fire = await insertSupplier(db, {
    name: '🔥 Горячий',
    sortOrder: -1,
    categoryIds: [ids.men],
  });
  ids.late = await insertSupplier(db, { name: 'Аааа последний', sortOrder: 5 });
  ids.off = await insertSupplier(db, {
    name: 'Выключенный',
    isActive: false,
    categoryIds: [ids.women],
  });

  ids.p1 = await insertProduct(db, {
    title: 'Первое',
    supplierId: ids.zeta,
    categoryId: ids.dresses,
    price: 1000,
    publishedAt: '2026-09-01T00:00:00Z',
  });
  ids.p2 = await insertProduct(db, {
    title: 'Второе',
    supplierId: ids.zeta,
    categoryId: ids.dresses,
    price: 2000,
    publishedAt: '2026-09-02T00:00:00Z',
  });
  ids.p3 = await insertProduct(db, {
    title: 'Черновик',
    supplierId: ids.zeta,
    categoryId: ids.dresses,
    price: 3000,
    status: 'draft',
  });
  ids.alien = await insertProduct(db, {
    title: 'Чужое',
    supplierId: ids.alpha,
    categoryId: ids.dresses,
    price: 4000,
  });

  subscriber = await signIn(ctx, { access: true });
  guest = await signIn(ctx);
});

afterAll(async () => {
  await ctx?.close();
});

async function suppliers(query: Record<string, string | number> = {}) {
  const response = await call(ctx, subscriber.token, 'GET', withQuery('/api/v1/suppliers', query));
  expect(response.statusCode, response.body).toBe(200);
  expect(response.headers['cache-control']).toBe('private, no-store');
  return supplierPageSchema.parse(response.json());
}

const names = (page: { items: { name: string }[] }) => page.items.map((item) => item.name);

describe('GET /v1/suppliers', () => {
  it('активные, sort_order → имя → id; аватар — supplier-thumb, без аватара — null', async () => {
    const page = await suppliers();
    expect(names(page)).toEqual(['🔥 Горячий', 'Альфа', 'Зета', 'Аааа последний']);
    const zeta = page.items.find((item) => item.id === ids.zeta);
    expect(zeta).toEqual({
      id: ids.zeta,
      name: 'Зета',
      description: 'Платья и юбки',
      avatar: {
        ...signer.sources('suppliers/zeta.png', 'supplier-thumb'),
        width: 47,
        height: 68,
        thumbhash: THUMBHASH.toString('base64'),
      },
    });
    expect(page.items.find((item) => item.id === ids.alpha)?.avatar).toBeNull();
  });

  it('фильтр по корневым категориям — ИЛИ; через запятую и повтором параметра', async () => {
    expect(names(await suppliers({ categories: ids.women as string }))).toEqual(['Альфа', 'Зета']);
    expect(names(await suppliers({ categories: `${ids.women},${ids.men}` }))).toEqual([
      '🔥 Горячий',
      'Альфа',
      'Зета',
    ]);
    const repeated = await call(
      ctx,
      subscriber.token,
      'GET',
      `/api/v1/suppliers?categories=${ids.men}&categories=${ids.women}`,
    );
    expect(names(supplierPageSchema.parse(repeated.json()))).toEqual([
      '🔥 Горячий',
      'Альфа',
      'Зета',
    ]);
    expect((await suppliers({ categories: ids.kids as string })).items).toEqual([]);
    const invalid = await call(ctx, subscriber.token, 'GET', '/api/v1/suppliers?categories=abc');
    expect(invalid.statusCode).toBe(400);
  });

  it('keyset по страницам в 1 запись = одна страница', async () => {
    const whole = await suppliers();
    const paged = await collectPages((cursor) =>
      suppliers(cursor === null ? { limit: 1 } : { limit: 1, cursor }),
    );
    expect(paged.pages).toBe(4);
    expect(paged.items.map((item) => item.id)).toEqual(whole.items.map((item) => item.id));
  });

  it('без доступа — 402 с данными шторки оплаты и no-store', async () => {
    const response = await call(ctx, guest.token, 'GET', '/api/v1/suppliers');
    expect(response.statusCode).toBe(402);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(paymentRequiredResponseSchema.parse(response.json()).paywall.plan.price_xtr).toBe(299);
  });
});

describe('GET /v1/suppliers/top — «ТОП поставщики недели» [9453]', () => {
  async function top() {
    const response = await call(ctx, subscriber.token, 'GET', '/api/v1/suppliers/top');
    expect(response.statusCode, response.body).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    return topSuppliersResponseSchema.parse(response.json());
  }

  /** Флаг из админки; правка сама поднимает версию каталога (триггер БД). */
  async function flag(isTop: boolean, ...keys: string[]) {
    const supplierIds = keys.map((key) => ids[key] as string);
    await ctx.db
      .updateTable('suppliers')
      .set({ is_top: isTop })
      .where('id', 'in', supplierIds)
      .execute();
  }

  it('без флагов — пустой блок', async () => {
    expect(await top()).toEqual({ items: [] });
  });

  it('первые три с флагом в порядке списка; выключенный не попадает; аватар — supplier-thumb', async () => {
    await flag(true, 'zeta', 'alpha', 'fire', 'late', 'off');
    const body = await top();
    // Порядок списка [9314]: sort_order −1, 0, 0 (по имени); «Аааа последний» (5) — за пределом.
    expect(names(body)).toEqual(['🔥 Горячий', 'Альфа', 'Зета']);
    expect(body.items.find((item) => item.id === ids.zeta)).toEqual({
      id: ids.zeta,
      name: 'Зета',
      description: 'Платья и юбки',
      avatar: {
        ...signer.sources('suppliers/zeta.png', 'supplier-thumb'),
        width: 47,
        height: 68,
        thumbhash: THUMBHASH.toString('base64'),
      },
    });
  });

  it('снятый флаг освобождает место следующему — без устаревшего кэша', async () => {
    await flag(false, 'fire');
    expect(names(await top())).toEqual(['Альфа', 'Зета', 'Аааа последний']);
    await flag(false, 'alpha', 'zeta', 'late', 'off');
    expect(await top()).toEqual({ items: [] });
  });

  it('без доступа — 402 с данными шторки оплаты, без поставщиков', async () => {
    await flag(true, 'zeta');
    const response = await call(ctx, guest.token, 'GET', '/api/v1/suppliers/top');
    expect(response.statusCode).toBe(402);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(paymentRequiredResponseSchema.parse(response.json()).paywall.plan.price_xtr).toBe(299);
    expect(response.body).not.toContain(ids.zeta as string);
    expect(response.body).not.toContain('Зета');
    await flag(false, 'zeta');
  });
});

describe('GET /v1/suppliers/:id и /products', () => {
  it('шапка страницы: аватар в пресете supplier-hero', async () => {
    const response = await call(ctx, subscriber.token, 'GET', `/api/v1/suppliers/${ids.zeta}`);
    expect(response.statusCode).toBe(200);
    const body = supplierSchema.parse(response.json());
    expect(body.avatar?.avif).toEqual(signer.sources('suppliers/zeta.png', 'supplier-hero').avif);
    expect(body.description).toBe('Платья и юбки');
  });

  it('ассортимент: только видимые товары поставщика, новые сначала', async () => {
    const response = await call(
      ctx,
      subscriber.token,
      'GET',
      `/api/v1/suppliers/${ids.zeta}/products`,
    );
    expect(response.statusCode).toBe(200);
    const page = productPageSchema.parse(response.json());
    expect(page.items.map((item) => item.id)).toEqual([ids.p2, ids.p1]);
  });

  it('выключенный и несуществующий поставщик — 404', async () => {
    for (const id of [ids.off, crypto.randomUUID()]) {
      for (const suffix of ['', '/products']) {
        const response = await call(
          ctx,
          subscriber.token,
          'GET',
          `/api/v1/suppliers/${id}${suffix}`,
        );
        expect(response.statusCode, `${id}${suffix}`).toBe(404);
      }
    }
  });
});

describe('POST /v1/suppliers/:id/contacts', () => {
  async function reveals(userId: string) {
    return ctx.db
      .selectFrom('contact_reveals')
      .select(['supplier_id'])
      .where('user_id', '=', userId)
      .execute();
  }

  it('контакты по порядку, каждое открытие — запись в contact_reveals', async () => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await call(
        ctx,
        subscriber.token,
        'POST',
        `/api/v1/suppliers/${ids.zeta}/contacts`,
      );
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('private, no-store');
      expect(supplierContactsResponseSchema.parse(response.json())).toEqual({
        contacts: [
          { type: 'telegram', value: 'https://t.me/zeta_shop' },
          { type: 'website', value: 'https://zeta.example' },
        ],
      });
    }
    expect(await reveals(subscriber.userId)).toEqual([
      { supplier_id: ids.zeta },
      { supplier_id: ids.zeta },
    ]);
  });

  it('поставщик без контактов — пустой список; выключенный — 404 без записи в журнал', async () => {
    const empty = await call(
      ctx,
      subscriber.token,
      'POST',
      `/api/v1/suppliers/${ids.alpha}/contacts`,
    );
    expect(supplierContactsResponseSchema.parse(empty.json())).toEqual({ contacts: [] });
    const before = (await reveals(subscriber.userId)).length;
    const off = await call(ctx, subscriber.token, 'POST', `/api/v1/suppliers/${ids.off}/contacts`);
    expect(off.statusCode).toBe(404);
    expect(await reveals(subscriber.userId)).toHaveLength(before);
  });

  it('без доступа — 402, журнал не пишется', async () => {
    const response = await call(ctx, guest.token, 'POST', `/api/v1/suppliers/${ids.zeta}/contacts`);
    expect(response.statusCode).toBe(402);
    expect(response.body).not.toContain('zeta_shop');
    expect(await reveals(guest.userId)).toEqual([]);
  });
});
