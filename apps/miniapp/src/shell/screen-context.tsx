import type { RegisteredRouter, RouteById, RouteIds } from '@tanstack/react-router';
import { createContext, use } from 'react';
import type { Tab } from '../navigation/tabs.ts';
import type { TabEntry } from './tab-state.ts';

// Контекст экрана в панели таба (shell/TabHost.tsx). Табы живут в <Activity> (PLAN §5.1), и
// скрытый таб продолжает рендерить свой экран, пока в активном идёт навигация. Поэтому экран
// берёт параметры и search только отсюда — из записи своего таба. Хуки роутера, которые читают
// текущий location (`Route.useParams`, `useSearch`, `useMatch`), в экранах не используем: в скрытом
// табе они вернули бы параметры активного. Навигация (`useNavigate`, `Link`) — можно.

type RouteTree = RegisteredRouter['routeTree'];
export type ScreenRouteId = RouteIds<RouteTree>;
type RouteTypes<TId extends ScreenRouteId> = RouteById<RouteTree, TId>['types'];

export interface PaneContextValue {
  tab: Tab;
  entry: TabEntry;
  /** Таб виден (не скрыт в <Activity>). Шторки скрытого таба закрыты. */
  active: boolean;
  /** Ref для корня TabScreen экрана: память прокрутки (shell/scroll-memory.ts). */
  scrollRef: (element: HTMLElement | null) => (() => void) | undefined;
}

const PaneContext = createContext<PaneContextValue | null>(null);

export const PaneProvider = PaneContext.Provider;

/** Панель таба без проверки маршрута — для общих заглушек экранов. */
export function usePane(): PaneContextValue {
  const pane = use(PaneContext);
  if (!pane) {
    throw new Error('Экран рендерится вне панели таба (shell/TabHost.tsx)');
  }
  return pane;
}

export interface Screen<TId extends ScreenRouteId> {
  tab: Tab;
  active: boolean;
  params: RouteTypes<TId>['allParams'];
  search: RouteTypes<TId>['fullSearchSchema'];
  scrollRef: PaneContextValue['scrollRef'];
}

/**
 * Данные экрана маршрута `routeId` из записи его таба: параметры и search уже разобраны
 * роутером (`params.parse`, `validateSearch`).
 */
export function useScreen<TId extends ScreenRouteId>(routeId: TId): Screen<TId> {
  const { tab, entry, active, scrollRef } = usePane();
  if (entry.routeId !== routeId) {
    throw new Error(`useScreen('${routeId}') в экране маршрута ${entry.routeId}`);
  }
  return {
    tab,
    active,
    params: entry.params as RouteTypes<TId>['allParams'],
    search: entry.search as RouteTypes<TId>['fullSearchSchema'],
    scrollRef,
  };
}
