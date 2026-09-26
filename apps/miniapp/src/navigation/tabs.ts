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

/** `params.parse` маршрута `/$tab`: чужой префикс — «не найдено», а не экран с мусорным табом. */
export function parseTabParams(raw: { tab: string }): { tab: Tab } {
  if (!isTab(raw.tab)) {
    throw notFound();
  }
  return { tab: raw.tab };
}
