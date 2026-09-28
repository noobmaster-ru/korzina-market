// TabScreen (PLAN §5.1): скролл-контейнер экрана таба. Каркас экранных шаблонов packages/ui/src/screens:
// - у каждого таба свой скролл (§5.1: табы живут в <Activity>, позиция сохраняется — это делает
//   приложение, этап 3.1), `overscroll-behavior-y: none` — без отскока не виден шов между фоном
//   webview и концом градиента;
// - фон `gradient-page` (§12.1) лежит на контенте и прокручивается вместе с ним;
// - `padding-bottom: 106` = 16 + 74 + 16: последний элемент не уходит под BottomNav (§5.1, §12.5);
// - слоты: `header` — прокручивается и уезжает (строка с логотипом главной, 9325), `pinned` —
//   закреплённая полоса (`sticky; top: 0`, слой `z-sticky`): полоса поиска главной [9325].
// SearchField и ScreenHeader остальных экранов прокручиваются с контентом (§5.1) — это `children`.
// BottomNav и шторки в каркас не входят: нав-бар живёт в корневом лэйауте приложения (этап 3.1),
// шторки — порталом в body.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../../lib/cx.ts';

/**
 * Атрибут корня TabScreen — скролл-контейнера экрана. По нему стенд находит, что прокручивать
 * (`visual.scrollY`, .storybook/preview.tsx), а приложение — контейнер активного таба.
 */
export const TAB_SCREEN_ATTR = 'data-tab-screen';

export interface TabScreenProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** Верх экрана, который уезжает при прокрутке (над `pinned`). */
  header?: ReactNode;
  /** Закреплённая полоса: `position: sticky; top: 0`, `z-sticky` (§5.1, 9325). */
  pinned?: ReactNode;
  /** Контент экрана: прокручивается вместе с фоном. */
  children: ReactNode;
  /** Класс обёртки контента (внутренние поля экрана, например `px-10`). */
  contentClassName?: string;
}

export function TabScreen({
  header,
  pinned,
  children,
  className,
  contentClassName,
  ...props
}: TabScreenProps) {
  return (
    <div
      {...{ [TAB_SCREEN_ATTR]: '' }}
      className={cx(
        // Высоту задаёт родитель (лэйаут таба во вьюпорт Telegram, на стенде — кадр 718,67).
        // Полоса прокрутки на iOS оверлейная и на эталонах не видна — скрываем и в Chrome.
        'relative h-full overflow-x-hidden overflow-y-auto overscroll-y-none [scrollbar-width:none]',
        className,
      )}
      {...props}
    >
      {/* Обёртка — в потоке: фон `gradient-page` растягивается на высоту контента (не меньше
          экрана) и прокручивается с ним; sticky-полоса закрепляется в её пределах. */}
      <div className="flex min-h-full flex-col bg-page pb-106">
        {header}
        {pinned !== undefined && <div className="sticky top-0 z-sticky">{pinned}</div>}
        <div className={cx('flex flex-col', contentClassName)}>{children}</div>
      </div>
    </div>
  );
}
