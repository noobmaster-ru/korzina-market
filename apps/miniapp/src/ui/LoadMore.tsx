import { TAB_SCREEN_ATTR } from '@tema/ui/screens';
import { useEffect, useLayoutEffect, useRef } from 'react';

// Подгрузка следующей страницы списка при прокрутке (keyset-страницы по 30, §6.2).

/** За сколько px до конца списка просить следующую страницу. */
const AHEAD_PX = 600;

export interface LoadMoreProps {
  /** Запросить следующую страницу. */
  onLoad: () => void;
  /** Есть ли что грузить и не идёт ли уже загрузка. */
  enabled: boolean;
  /**
   * Сколько записей уже загружено. Датчик пересоздаётся на каждую новую страницу: если после
   * загрузки конец списка всё ещё виден, наблюдатель сработает снова.
   */
  loaded: number;
}

/** Невидимый датчик в конце списка. Корень наблюдения — скролл-контейнер экрана (TabScreen). */
export function LoadMore({ onLoad, enabled, loaded }: LoadMoreProps) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onLoad);
  useLayoutEffect(() => {
    latest.current = onLoad;
  });

  // `loaded` в зависимостях нарочно: новая страница — новый наблюдатель.
  useEffect(() => {
    const element = ref.current;
    if (!enabled || element === null || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) latest.current();
      },
      {
        root: element.closest(`[${TAB_SCREEN_ATTR}]`),
        rootMargin: `0px 0px ${AHEAD_PX}px 0px`,
      },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [enabled, loaded]);

  return <div ref={ref} aria-hidden className="h-1 w-full shrink-0" />;
}
