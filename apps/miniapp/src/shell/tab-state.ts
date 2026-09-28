import { type Tab, tabOfPath } from '../navigation/tabs.ts';

// Состояние табов каркаса (PLAN §5.1): какой экран открыт в каждом табе. Табы живут в <Activity>
// (shell/TabHost.tsx), поэтому таб, из которого ушли, продолжает показывать свой экран — его
// запись здесь не меняется, пока в этот таб не вернутся.

/** Экран, открытый в табе. */
export interface TabEntry {
  /**
   * Ключ экземпляра экрана — history-ключ перехода, который открыл этот путь. Меняется только
   * со сменой пути в табе: search — состояние экрана (запрос, сортировка, шторка), поэтому
   * правка `?q=` и возврат на таб не пересоздают экран. По этому же ключу помнится прокрутка
   * (shell/scroll-memory.ts): «назад» возвращает прежнюю запись истории, по её ключу находится
   * прежний экземпляр (`TabsState.history`), а с ним — и позиция; новый переход на тот же
   * путь — новый ключ, экран сверху.
   */
  key: string;
  /** Маршрут экрана (`routeId` листового match). */
  routeId: string;
  pathname: string;
  params: Readonly<Record<string, unknown>>;
  search: Readonly<Record<string, unknown>>;
  /** Куда вернуться при переключении на таб: путь и search без `?sheet=`. */
  href: string;
  /**
   * Индекс записи истории (`__TSR_index`), на которой экран открыт сейчас. Возврат на таб —
   * новая запись с тем же экраном, поэтому индекс у экрана меняется.
   */
  index: number;
}

/** Предыдущий экран таба — куда ведёт кнопка «назад» на экране. */
export interface BackTarget {
  /** Индекс его записи истории: «назад» — прыжок на неё (`history.go`), через записи других табов. */
  index: number;
  href: string;
  /** Экземпляр экрана на той записи: замена записи другим экраном делает цель недействительной. */
  instance: string;
}

/** Запись истории, на которую ещё можно вернуться: экран на ней и её индекс. */
export interface HistoryEntry {
  /** Ключ экземпляра экрана (`TabEntry.key`). */
  instance: string;
  /** Индекс записи (`__TSR_index`). */
  index: number;
}

export interface TabsState {
  /** Активный таб. `undefined` — путь не принадлежит ни одному табу (экран «не найдено»). */
  active: Tab | undefined;
  entries: Readonly<Partial<Record<Tab, TabEntry>>>;
  /**
   * Записи истории, на которые можно вернуться: ключ записи (`__TSR_key`) → экран и индекс.
   * Замена адреса (`?q=`, `?sort=` с replace) даёт записи новый ключ, а экран тот же: «назад»
   * на такую запись находит прежний экземпляр — с ним и его прокрутку (shell/scroll-memory.ts).
   * Переход вперёд обрезает историю после текущей записи — такие записи отсюда уходят.
   */
  history: Readonly<Record<string, HistoryEntry>>;
  /** Экземпляр экрана → предыдущий экран его таба (для «назад»), пока та запись цела. */
  back: Readonly<Record<string, BackTarget>>;
  /** Индекс текущей записи истории; `undefined` — переходов ещё не было. */
  position: number | undefined;
}

export const INITIAL_TABS_STATE: TabsState = {
  active: undefined,
  entries: {},
  history: {},
  back: {},
  position: undefined,
};

/** Разрешённое роутером место: листовой match и его location. */
export interface ResolvedScreen {
  /** History-ключ записи (`__TSR_key`). */
  key: string;
  /** Индекс записи истории (`__TSR_index`): растёт с каждым переходом вперёд. */
  index: number;
  routeId: string;
  pathname: string;
  /** `?…` как в адресной строке, пустая строка — без search. */
  searchStr: string;
  params: Readonly<Record<string, unknown>>;
  search: Readonly<Record<string, unknown>>;
  /** Роутер не нашёл экран (неизвестный путь или чужой префикс таба). */
  notFound: boolean;
}

/**
 * Search без `sheet=`: шторка открывается поверх экрана и в состояние таба не входит —
 * вернувшись на таб, пользователь видит экран без шторки. Остальные параметры сохраняются
 * байт в байт: их кодирование — дело роутера (router.ts), пересобирать строку не нужно.
 */
export function withoutSheet(searchStr: string): string {
  const parts = searchStr
    .replace(/^\?/, '')
    .split('&')
    .filter((part) => part !== '' && part !== 'sheet' && !part.startsWith('sheet='));
  return parts.length > 0 ? `?${parts.join('&')}` : '';
}

/** Копия словаря без записей, для которых `drop` вернул true. */
function omit<T>(record: Readonly<Record<string, T>>, drop: (value: T) => boolean) {
  const kept = Object.entries(record).filter(([, value]) => !drop(value));
  return kept.length === Object.keys(record).length ? record : Object.fromEntries(kept);
}

/**
 * Следующее состояние табов после перехода. «Не найдено» записи табов не трогает: экрана
 * «не найдено» нет [уточнить], все панели скрыты, нав-бар ведёт обратно в табы.
 */
export function applyScreen(state: TabsState, next: ResolvedScreen): TabsState {
  const tab = next.notFound ? undefined : tabOfPath(next.pathname);
  const current = tab === undefined ? undefined : state.entries[tab];
  const sameScreen =
    current !== undefined && current.pathname === next.pathname && current.routeId === next.routeId;
  // Экран записи: возврат по истории — экран той записи; тот же путь в табе (замена `?q=`,
  // возврат на таб) — тот же экран; иначе новый экран с ключом этой записи.
  const known = state.history[next.key];
  const instance = known?.instance ?? (sameScreen ? current.key : next.key);

  let { history, back } = state;
  const { position } = state;
  if (known === undefined && position !== undefined) {
    if (next.index > position) {
      // Переход вперёд: всё, что было после прежней записи, браузер отбросил.
      history = omit(history, (entry) => entry.index > position);
      back = omit(back, (target) => target.index > position);
    } else if (next.index === position) {
      // Замена записи: прежний ключ этого индекса не вернуть, а другой экран на нём — не цель
      // для «назад».
      history = omit(history, (entry) => entry.index === position);
      back = omit(back, (target) => target.index === position && target.instance !== instance);
    }
  }
  history = { ...history, [next.key]: { instance, index: next.index } };

  if (tab === undefined) {
    return { ...state, active: undefined, history, back, position: next.index };
  }
  const entry: TabEntry = {
    key: instance,
    routeId: next.routeId,
    pathname: next.pathname,
    params: next.params,
    search: next.search,
    href: `${next.pathname}${withoutSheet(next.searchStr)}`,
    index: next.index,
  };
  // Переход вглубь таба (запись дальше записи прежнего экрана): запоминаем, откуда пришли.
  // «Назад» по истории (индекс меньше) и замена адреса (тот же индекс) — не переход вглубь.
  if (!sameScreen && current !== undefined && next.index > current.index) {
    back = {
      ...back,
      [instance]: { index: current.index, href: current.href, instance: current.key },
    };
  }
  return {
    active: tab,
    entries: { ...state.entries, [tab]: entry },
    history,
    back,
    position: next.index,
  };
}
