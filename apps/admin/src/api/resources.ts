import type { AdminRoleName } from '@tema/contracts';

// Ресурсы админки (§11) и их пути в admin API. Имя ресурса Refine = сегмент пути
// `/api/admin/v1/<имя>`. Роли повторяют `adminRoles` контрактов (CATALOG_ROLES / ADMIN_ONLY
// в @tema/contracts): рантайм контрактов в бандл не тянем, совпадение проверяет
// test/resources.test.ts.

/** Каталог и FAQ: admin и moderator. [уточнить] Матрицы ролей в §11 нет. */
export const CATALOG_ROLES: readonly AdminRoleName[] = ['admin', 'moderator'];
/** Настройки, тариф, пользователи, журнал: только admin. [уточнить] */
export const ADMIN_ONLY: readonly AdminRoleName[] = ['admin'];

export const RESOURCE_NAMES = [
  'categories',
  'tiles',
  'suppliers',
  'products',
  'faq',
  'settings',
  'plans',
  'users',
  'audit',
] as const;
export type ResourceName = (typeof RESOURCE_NAMES)[number];

/** Кому доступен ресурс целиком (все его маршруты в контрактах с одинаковыми ролями). */
export const RESOURCE_ROLES: Readonly<Record<ResourceName, readonly AdminRoleName[]>> = {
  categories: CATALOG_ROLES,
  tiles: CATALOG_ROLES,
  suppliers: CATALOG_ROLES,
  products: CATALOG_ROLES,
  faq: CATALOG_ROLES,
  settings: ADMIN_ONLY,
  plans: ADMIN_ONLY,
  users: ADMIN_ONLY,
  audit: ADMIN_ONLY,
};

/**
 * Ресурсы-одиночки: одна запись без id (`GET`/`PATCH /settings`). В Refine у них условный id
 * `SINGLETON_ID`, в запрос он не попадает.
 */
export const SINGLETON_RESOURCES: ReadonlySet<string> = new Set<ResourceName>(['settings']);
export const SINGLETON_ID = 'current';

export function isResourceName(name: string): name is ResourceName {
  return (RESOURCE_NAMES as readonly string[]).includes(name);
}

/** Путь ресурса относительно `ADMIN_API_BASE`. Неизвестное имя — ошибка разработки. */
export function resourcePath(resource: string, id?: string | number): string {
  if (!isResourceName(resource)) {
    throw new Error(`admin API: неизвестный ресурс «${resource}»`);
  }
  if (id === undefined || SINGLETON_RESOURCES.has(resource)) {
    return resource;
  }
  return `${resource}/${encodeURIComponent(String(id))}`;
}

/** Нестандартные действия (provider.custom): перетаскивание, картинки, загрузки. */
export const adminPaths = {
  /** `PUT` — порядок (`reorderBodySchema`; у категорий ещё `parent_id`). */
  order: (resource: 'categories' | 'tiles' | 'suppliers' | 'faq') => `${resource}/order`,
  /** `PUT` — привязать загрузку (202), `DELETE` — убрать картинку. */
  categoryImage: (id: string) => `categories/${encodeURIComponent(id)}/image`,
  tileImage: (id: string) => `tiles/${encodeURIComponent(id)}/image`,
  supplierAvatar: (id: string) => `suppliers/${encodeURIComponent(id)}/avatar`,
  /** `POST` — добавить фото (202 со строкой `pending`). */
  productImages: (id: string) => `products/${encodeURIComponent(id)}/images`,
  productImage: (id: string, imageId: string) =>
    `products/${encodeURIComponent(id)}/images/${encodeURIComponent(imageId)}`,
  /** `PUT` — порядок фото товара, первое — обложка. */
  productImagesOrder: (id: string) => `products/${encodeURIComponent(id)}/images/order`,
  /** Тексты бота: `GET` — список, `PUT` — правка, `DELETE` — вернуть текст по умолчанию. */
  botTexts: 'bot/texts',
  botText: (key: string) => `bot/texts/${encodeURIComponent(key)}`,
  /** Баннеры бота: `GET` — слоты; `PUT` — привязать загрузку (202), `DELETE` — убрать. */
  botBanners: 'bot/banners',
  botBannerImage: (key: string) => `bot/banners/${encodeURIComponent(key)}/image`,
  /** `POST` — подпись запроса Uppy к S3 (`uploadSignBodySchema`). */
  uploadSign: 'uploads/sign',
  /** Оплата пользователя: `GET` — подписки, платежи, согласия; `POST` — вернуть платёж (202). */
  userBilling: (id: string) => `users/${encodeURIComponent(id)}/billing`,
  paymentRefund: (id: string) => `payments/${encodeURIComponent(id)}/refund`,
  login: 'auth/login',
  logout: 'auth/logout',
  me: 'auth/me',
} as const;
