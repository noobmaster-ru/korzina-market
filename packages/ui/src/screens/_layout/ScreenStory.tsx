// ScreenStory — хелпер экранных историй (этап 2, шаг 3): экранный шаблон + BottomNav + шторка
// поверх. В приложении BottomNav живёт в корневом лэйауте (этап 3.1), а не в шаблоне экрана, поэтому
// его добавляет только история. Только для историй: в пакет не экспортируется.
import type { ReactNode } from 'react';
import { BottomNav, type BottomNavProps, type BottomNavTab } from '../../navigation/BottomNav.tsx';

/**
 * Подписи табов для скринридера. На скриншотах подписей нет, в TEXTS.md их нет [уточнить] —
 * строки задаёт приложение; здесь — как в историях BottomNav.
 */
export const NAV_LABELS: Record<BottomNavTab, string> = {
  catalog: 'Каталог',
  home: 'Главная',
  favorites: 'Избранное',
  profile: 'Профиль',
};

export interface ScreenStoryNav extends Pick<BottomNavProps, 'active' | 'bottomOffset'> {
  /** Бейдж на сердце: товары + поставщики в избранном (9321: «4»). По умолчанию 0. */
  favoritesCount?: number;
}

export interface ScreenStoryProps {
  /** Экранный шаблон (корень — TabScreen). */
  children: ReactNode;
  /**
   * Нав-бар: активный таб, бейдж и отступ снизу (16 + клавиатура на 9319). `null` — без нав-бара
   * (он закрыт или не виден на эталоне).
   */
  nav: ScreenStoryNav | null;
  /**
   * Шторка поверх экрана (BottomSheet и производные — открытые, `open`). Рендерится порталом
   * в body, её подложка перекрывает нав-бар (§5.1, слои `z-backdrop` / `z-sheet`).
   */
  sheet?: ReactNode;
}

export function ScreenStory({ children, nav, sheet }: ScreenStoryProps) {
  return (
    <>
      {children}
      {/* `fixed`: в кадре стенда containing block — сам кадр (contain: layout), низ — 718,67. */}
      {nav && (
        <BottomNav
          active={nav.active}
          favoritesCount={nav.favoritesCount ?? 0}
          bottomOffset={nav.bottomOffset}
          labels={NAV_LABELS}
        />
      )}
      {sheet}
    </>
  );
}
