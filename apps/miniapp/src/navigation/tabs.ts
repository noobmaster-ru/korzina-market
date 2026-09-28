import { notFound } from '@tanstack/react-router';

/**
 * Табы нижней навигации (§5.1). Стек экрана открывается внутри таба, из которого пришли,
 * поэтому префикс таба есть в URL (`/$tab/p/$productId`), и после перезагрузки
 * восстанавливается нужный таб.
 */
export const TABS = ['home', 'catalog', 'favorites', 'profile'] as const;
export type Tab = (typeof TABS)[number];

export function isTab(value: unknown): value is Tab {
  return typeof value === 'string' && (TABS as readonly string[]).includes(value);
}

/** Корни табов: сюда ведёт нав-бар, пока в табе не было переходов (§5.1). */
export const TAB_ROOTS = {
  home: '/home',
  catalog: '/catalog',
  favorites: '/favorites',
  profile: '/profile',
} as const satisfies Record<Tab, string>;

/**
 * Таб экрана по пути. Первый сегмент любого экрана — таб: корни (`/home`), стеки
 * (`/catalog/p/1`) и экраны «Профиля» (`/profile/faq`).
 */
export function tabOfPath(pathname: string): Tab | undefined {
  const segment = pathname.split('/', 2)[1];
  return isTab(segment) ? segment : undefined;
}

/** `params.parse` маршрута `/$tab`: чужой префикс — «не найдено», а не экран с мусорным табом. */
export function parseTabParams(raw: { tab: string }): { tab: Tab } {
  if (!isTab(raw.tab)) {
    throw notFound();
  }
  return { tab: raw.tab };
}
