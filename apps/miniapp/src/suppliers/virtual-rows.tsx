import { useVirtualizer, type VirtualItem } from '@tanstack/react-virtual';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

// Виртуализация списка поставщиков (PLAN §5.1: 400–500 строк — в одну колонку; §5.3: списки
// длиннее ~60 записей). Скролл-контейнер — корень TabScreen экрана. В `ul` списка рендерятся
// только видимые строки и две распорки (`aria-hidden`) на высоту остальных: строки остаются
// прямыми детьми списка, раскладка шаблона и его поля не меняются.

/** Оценка высоты строки: 96, строка с описанием в 2 строки — 98 (SupplierList). */
const ROW_ESTIMATE = 96;
/** Строк за краем экрана с каждой стороны: 4 × 96 — без пустых мест при быстрой прокрутке. */
const OVERSCAN = 4;

/**
 * Замеры строк по экземпляру экрана (TabEntry.key): «назад» возвращает экран с прежними высотами,
 * и память прокрутки (shell/scroll-memory.ts) встаёт точно, а не по оценке 96. Хранятся последние.
 */
const snapshots = new Map<string, VirtualItem[]>();
const SNAPSHOTS_MAX = 20;

function saveSnapshot(key: string, snapshot: VirtualItem[]): void {
  snapshots.delete(key);
  snapshots.set(key, snapshot);
  for (const old of snapshots.keys()) {
    if (snapshots.size <= SNAPSHOTS_MAX) break;
    snapshots.delete(old);
  }
}

export interface VirtualRowsOptions<T> {
  items: readonly T[];
  getKey: (item: T) => string;
  /** Скролл-контейнер экрана — корень TabScreen. */
  getScrollElement: () => HTMLElement | null;
  /** Экземпляр экрана (TabEntry.key): под ним хранятся замеры строк. */
  instanceKey: string;
}

export interface VirtualRow<T> {
  item: T;
  /** Место в списке. */
  index: number;
  /** Для строки (`li`): `ref` — замер высоты, `data-index` — место в списке для замера. */
  props: { ref: (node: HTMLLIElement | null) => void; 'data-index': number };
}

export interface VirtualRows<T> {
  rows: VirtualRow<T>[];
  /** Распорка перед видимыми строками — первый ребёнок списка. */
  before: ReactNode;
  /** Распорка после них. */
  after: ReactNode;
}

export function useVirtualRows<T>({
  items,
  getKey,
  getScrollElement,
  instanceKey,
}: VirtualRowsOptions<T>): VirtualRows<T> {
  const spacer = useRef<HTMLLIElement>(null);
  // Где начинаются строки — от верха контента скролл-контейнера. Над списком — шапка и карточка
  // фильтра, её высота меняется с текстом фильтра: меряем после каждого рендера.
  const [scrollMargin, setScrollMargin] = useState(0);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement,
    estimateSize: () => ROW_ESTIMATE,
    overscan: OVERSCAN,
    scrollMargin,
    getItemKey: (index) => {
      const item = items[index];
      return item === undefined ? index : getKey(item);
    },
    initialMeasurementsCache: snapshots.get(instanceKey),
  });

  useLayoutEffect(() => {
    const scroller = getScrollElement();
    const node = spacer.current;
    if (!scroller || !node) return;
    // Не offsetTop: он считается от ближайшего позиционированного предка, а нужен скролл-контейнер.
    const top =
      node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    const margin = Math.round(top * 3) / 3;
    if (Math.abs(margin - scrollMargin) >= 0.33) setScrollMargin(margin);
  });

  // Уход с экрана и скрытие таба (<Activity> снимает эффекты) — сохранить замеры.
  useEffect(
    () => () => saveSnapshot(instanceKey, virtualizer.takeSnapshot()),
    [instanceKey, virtualizer],
  );

  const visible = virtualizer.getVirtualItems();
  const first = visible[0];
  const last = visible.at(-1);
  const top = first === undefined ? 0 : first.start - scrollMargin;
  const bottom = last === undefined ? 0 : virtualizer.getTotalSize() - (last.end - scrollMargin);

  const rows: VirtualRow<T>[] = [];
  for (const entry of visible) {
    const item = items[entry.index];
    if (item === undefined) continue;
    rows.push({
      item,
      index: entry.index,
      props: { ref: virtualizer.measureElement, 'data-index': entry.index },
    });
  }

  return {
    rows,
    before: <li key="before" ref={spacer} aria-hidden style={{ height: top }} />,
    after: <li key="after" aria-hidden style={{ height: Math.max(0, bottom) }} />,
  };
}
