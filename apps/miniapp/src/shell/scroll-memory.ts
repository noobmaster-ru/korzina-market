// Память прокрутки экранов (PLAN §5.1: «позиция скролла сохраняется»). У каждого экрана свой
// скролл-контейнер — корень TabScreen. Позиция живёт по ключу экземпляра экрана (TabEntry.key):
// - таб скрыт в <Activity> — его DOM цел, но `display: none` сбрасывает прокрутку, а React на
//   время скрытия отцепляет ref; при показе ref цепляется снова и возвращает позицию;
// - «назад» в табе — экран создаётся заново с history-ключом прежней записи, и позиция
//   возвращается, как только контент дорастёт до неё (данные приходят из кэша Query, картинки
//   догружаются).

/** Позиции по ключу экземпляра экрана, на сеанс. */
export type ScrollPositions = Map<string, number>;

const positions: ScrollPositions = new Map();

/** Действия пользователя, после которых прокрутку уже не возвращаем. */
const USER_SCROLL_EVENTS = ['touchstart', 'wheel', 'keydown', 'pointerdown'] as const;

/**
 * Callback ref для корня TabScreen: восстанавливает прокрутку экземпляра `key` и дальше её
 * запоминает. Возвращает очистку (React 19 вызывает её при отцеплении ref).
 */
export function createScrollMemoryRef(key: string, store: ScrollPositions = positions) {
  return (element: HTMLElement | null): (() => void) | undefined => {
    if (!element) return undefined;
    // Цель восстановления; `undefined` — восстанавливать нечего или уже не нужно.
    let target = store.get(key);
    let observer: ResizeObserver | undefined;

    const stop = () => {
      target = undefined;
      observer?.disconnect();
      observer = undefined;
    };
    const restore = () => {
      if (target === undefined) return;
      element.scrollTop = target;
      // Дошли — хватит. Не дошли (контент короче) — ждём, пока он вырастет.
      if (Math.abs(element.scrollTop - target) < 1) stop();
    };
    const save = () => {
      // Пока идёт восстановление, события прокрутки вызывает оно само: промежуточные
      // (упёршиеся в низ короткого контента) позиции не сохраняем.
      if (target === undefined) store.set(key, element.scrollTop);
    };

    if (target !== undefined && target > 0) {
      restore();
      if (target !== undefined && typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(restore);
        // Растёт обёртка контента внутри скролл-контейнера (TabScreen), а не он сам.
        observer.observe(element.firstElementChild ?? element);
      }
    } else {
      target = undefined;
    }

    element.addEventListener('scroll', save, { passive: true });
    for (const type of USER_SCROLL_EVENTS) {
      element.addEventListener(type, stop, { passive: true });
    }
    return () => {
      element.removeEventListener('scroll', save);
      for (const type of USER_SCROLL_EVENTS) {
        element.removeEventListener(type, stop);
      }
      observer?.disconnect();
    };
  };
}
