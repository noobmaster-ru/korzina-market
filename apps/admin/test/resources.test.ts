import {
  ADMIN_ONLY,
  adminAuditListQuerySchema,
  adminProductListQuerySchema,
  adminRoutes,
  adminSupplierListQuerySchema,
  adminUserListQuerySchema,
  CATALOG_ROLES,
} from '@tema/contracts';
import { describe, expect, it } from 'vitest';
import { canAccess, createAccessControlProvider } from '../src/api/access-control.ts';
import { ADMIN_API_BASE } from '../src/api/http.ts';
import {
  adminPaths,
  RESOURCE_NAMES,
  RESOURCE_ROLES,
  resourcePath,
  ADMIN_ONLY as UI_ADMIN_ONLY,
  CATALOG_ROLES as UI_CATALOG_ROLES,
} from '../src/api/resources.ts';
import { AUDIT_FILTER_MAX_LENGTH, SEARCH_MAX_LENGTH } from '../src/lib/limits.ts';

// Админка подключает контракты только типами (без zod в бандле), поэтому пути и роли
// повторены в src/api/resources.ts. Этот тест держит их в согласии с @tema/contracts.

const routes = Object.values(adminRoutes);

function routeFor(method: string, path: string) {
  return routes.find((route) => route.method === method && route.path === path);
}

describe('ресурсы и роли — как в контрактах', () => {
  it('константы ролей совпадают', () => {
    expect(UI_CATALOG_ROLES).toEqual(CATALOG_ROLES);
    expect(UI_ADMIN_ONLY).toEqual(ADMIN_ONLY);
  });

  it('у каждого ресурса есть GET-маршрут, и роли всех его маршрутов — как в RESOURCE_ROLES', () => {
    for (const resource of RESOURCE_NAMES) {
      const base = `${ADMIN_API_BASE}/${resource}`;
      expect(routeFor('GET', base), base).toBeDefined();
      const own = routes.filter(
        (route) => route.path === base || route.path.startsWith(`${base}/`),
      );
      for (const route of own) {
        expect(route.adminRoles, `${route.method} ${route.path}`).toEqual(RESOURCE_ROLES[resource]);
      }
    }
  });

  it('пути нестандартных действий существуют в контрактах', () => {
    const id = ':id';
    const expected: [string, string][] = [
      ['PUT', adminPaths.order('categories')],
      ['PUT', adminPaths.order('tiles')],
      ['PUT', adminPaths.order('suppliers')],
      ['PUT', adminPaths.order('faq')],
      ['PUT', adminPaths.categoryImage(id)],
      ['DELETE', adminPaths.categoryImage(id)],
      ['PUT', adminPaths.tileImage(id)],
      ['DELETE', adminPaths.tileImage(id)],
      ['PUT', adminPaths.supplierAvatar(id)],
      ['DELETE', adminPaths.supplierAvatar(id)],
      ['POST', adminPaths.productImages(id)],
      ['DELETE', adminPaths.productImage(id, ':imageId')],
      ['PUT', adminPaths.productImagesOrder(id)],
      ['GET', adminPaths.botTexts],
      ['PUT', adminPaths.botText(':key')],
      ['DELETE', adminPaths.botText(':key')],
      ['GET', adminPaths.botBanners],
      ['PUT', adminPaths.botBannerImage(':key')],
      ['DELETE', adminPaths.botBannerImage(':key')],
      ['POST', adminPaths.uploadSign],
      ['POST', adminPaths.login],
      ['POST', adminPaths.logout],
      ['GET', adminPaths.me],
    ];
    for (const [method, path] of expected) {
      // encodeURIComponent(':id') = '%3Aid' — возвращаем шаблон пути контракта.
      const full = `${ADMIN_API_BASE}/${path}`.replaceAll('%3A', ':');
      expect(routeFor(method, full), `${method} ${full}`).toBeDefined();
    }
  });

  it('стандартные операции ресурсов есть в контрактах', () => {
    for (const resource of ['categories', 'tiles', 'suppliers', 'products', 'faq'] as const) {
      const base = `${ADMIN_API_BASE}/${resource}`;
      for (const [method, path] of [
        ['GET', base],
        ['POST', base],
        ['GET', `${base}/:id`],
        ['PATCH', `${base}/:id`],
        ['DELETE', `${base}/:id`],
      ] as const) {
        expect(routeFor(method, path), `${method} ${path}`).toBeDefined();
      }
    }
    expect(routeFor('PATCH', `${ADMIN_API_BASE}/settings`)).toBeDefined();
    expect(routeFor('PATCH', `${ADMIN_API_BASE}/plans/:id`)).toBeDefined();
    expect(routeFor('GET', `${ADMIN_API_BASE}/users/:id`)).toBeDefined();
  });

  it('страница «Бот» без CRUD-ресурса: её маршруты — с ролями каталога, как в меню', () => {
    const bot = routes.filter((route) => route.path.startsWith(`${ADMIN_API_BASE}/bot/`));
    expect(bot).toHaveLength(6);
    for (const route of bot) {
      expect(route.adminRoles, `${route.method} ${route.path}`).toEqual(CATALOG_ROLES);
    }
    // Ресурса `bot` нет в RESOURCE_NAMES: в меню он доступен любой роли, как и маршруты.
    expect(canAccess('moderator', 'bot')).toBe(true);
  });

  it('resourcePath: id экранируется, у одиночки id нет', () => {
    expect(resourcePath('products', 'a/b')).toBe('products/a%2Fb');
    expect(resourcePath('settings', 'current')).toBe('settings');
    expect(() => resourcePath('nope')).toThrow();
  });
});

describe('доступ по ролям в интерфейсе', () => {
  it('модератору — каталог и FAQ, без настроек, тарифа, пользователей и журнала', () => {
    for (const resource of ['categories', 'tiles', 'suppliers', 'products', 'faq']) {
      expect(canAccess('moderator', resource)).toBe(true);
      expect(canAccess('admin', resource)).toBe(true);
    }
    for (const resource of ['settings', 'plans', 'users', 'audit']) {
      expect(canAccess('moderator', resource)).toBe(false);
      expect(canAccess('admin', resource)).toBe(true);
    }
  });

  it('без роли (не вошёл) — ничего; страницы без ресурса — любому вошедшему', () => {
    expect(canAccess(undefined, 'products')).toBe(false);
    expect(canAccess('moderator', undefined)).toBe(true);
  });

  it('accessControlProvider спрашивает роль и объясняет отказ', async () => {
    const provider = createAccessControlProvider(async () => 'moderator');
    await expect(provider.can({ resource: 'products', action: 'list' })).resolves.toEqual({
      can: true,
    });
    await expect(provider.can({ resource: 'settings', action: 'list' })).resolves.toMatchObject({
      can: false,
      reason: expect.stringMatching(/администратор/),
    });
    expect(provider.options?.buttons).toEqual({
      enableAccessControl: true,
      hideIfUnauthorized: true,
    });
  });
});

describe('длины фильтров совпадают со схемами admin API', () => {
  // Длиннее — 400 с английским текстом zod; поля ввода обрезают раньше (src/lib/limits.ts).
  it('поиск ?q= — SEARCH_MAX_LENGTH', () => {
    for (const schema of [
      adminUserListQuerySchema,
      adminSupplierListQuerySchema,
      adminProductListQuerySchema,
    ]) {
      expect(schema.safeParse({ q: 'я'.repeat(SEARCH_MAX_LENGTH) }).success).toBe(true);
      expect(schema.safeParse({ q: 'я'.repeat(SEARCH_MAX_LENGTH + 1) }).success).toBe(false);
    }
  });

  it('фильтры журнала — AUDIT_FILTER_MAX_LENGTH', () => {
    for (const field of ['entity', 'entity_id']) {
      const ok = { [field]: 'x'.repeat(AUDIT_FILTER_MAX_LENGTH) };
      const tooLong = { [field]: 'x'.repeat(AUDIT_FILTER_MAX_LENGTH + 1) };
      expect(adminAuditListQuerySchema.safeParse(ok).success).toBe(true);
      expect(adminAuditListQuerySchema.safeParse(tooLong).success).toBe(false);
    }
  });
});
