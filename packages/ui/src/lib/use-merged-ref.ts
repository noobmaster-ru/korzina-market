// Склейка своего ref компонента с внешним `ref` из пропсов. В React 19 `ref` — обычный проп:
// разворот `{...props}` после `ref={inner}` его перетирает, поэтому оба склеиваются в один
// callback-ref. Функция-ref получает `null` при размонтировании (или вызывается её cleanup, если
// она его вернула), объект обнуляется. Нужна AppHeader (сворачивание), BottomSheet (фокус при
// открытии), HotCarousel (края карусели).
import { type Ref, type RefObject, useCallback } from 'react';

export function useMergedRef<T>(
  inner: RefObject<T | null>,
  outer: Ref<T> | undefined,
): (node: T | null) => () => void {
  return useCallback(
    (node: T | null) => {
      inner.current = node;
      const cleanup = typeof outer === 'function' ? outer(node) : undefined;
      if (outer && typeof outer === 'object') outer.current = node;
      return () => {
        inner.current = null;
        if (typeof cleanup === 'function') cleanup();
        else if (typeof outer === 'function') outer(null);
        else if (outer) outer.current = null;
      };
    },
    [inner, outer],
  );
}
