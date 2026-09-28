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
   * прежний экземпляр (`TabsState.instances`), а с ним — и позиция; новый переход на тот же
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
}

export interface TabsState {
  /** Активный таб. `undefined` — путь не принадлежит ни одному табу (экран «не найдено»). */
  active: Tab | undefined;
  entries: Readonly<Partial<Record<Tab, TabEntry>>>;
  /**
   * Ключ записи истории → ключ экземпляра экрана. Замена адреса (`?q=` с replace) даёт записи
   * новый ключ, а экран тот же: «назад» на такую запись должен найти прежний экземпляр — с ним
   * и его прокрутку (shell/scroll-memory.ts).
   */
  instances: Readonly<Record<string, string>>;
}

export const INITIAL_TABS_STATE: TabsState = { active: undefined, entries: {}, instances: {} };

/** Разрешённое роутером место: листовой match и его location. */
export interface ResolvedScreen {
  /** History-ключ записи (`__TSR_key`). */
  key: string;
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

/**
 * Следующее состояние табов после перехода. «Не найдено» записи табов не трогает: экрана
 * «не найдено» нет [уточнить], все панели скрыты, нав-бар ведёт обратно в табы.
 */
export function applyScreen(state: TabsState, next: ResolvedScreen): TabsState {
  const tab = next.notFound ? undefined : tabOfPath(next.pathname);
  if (tab === undefined) {
    return state.active === undefined ? state : { ...state, active: undefined };
  }
  const current = state.entries[tab];
  const sameScreen =
    current !== undefined && current.pathname === next.pathname && current.routeId === next.routeId;
  const key = sameScreen ? current.key : (state.instances[next.key] ?? next.key);
  const entry: TabEntry = {
    key,
    routeId: next.routeId,
    pathname: next.pathname,
    params: next.params,
    search: next.search,
    href: `${next.pathname}${withoutSheet(next.searchStr)}`,
  };
  return {
    active: tab,
    entries: { ...state.entries, [tab]: entry },
    instances: key === next.key ? state.instances : { ...state.instances, [next.key]: key },
  };
}
