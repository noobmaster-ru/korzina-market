import { type AnyRoute, useRouter } from '@tanstack/react-router';
import { EmptyState } from '@tema/ui';
import { TabScreen } from '@tema/ui/screens';
import { Activity, Component, type ReactNode, Suspense, useMemo } from 'react';
import { TABS, type Tab } from '../navigation/tabs.ts';
import { report } from '../platform/report.ts';
import { STATE_TEXTS } from '../texts.ts';
import { type PaneContextValue, PaneProvider } from './screen-context.tsx';
import { createScrollMemoryRef } from './scroll-memory.ts';
import type { TabEntry, TabsState } from './tab-state.ts';

// Табы (PLAN §5.1): у каждого своя панель на весь экран и свой скролл-контейнер (корень
// TabScreen экрана). Панели живут в <Activity>: ушли из таба — его экран скрыт, но состояние
// и DOM целы; вернулись — он такой же, каким его оставили. Панель появляется при первом
// заходе в таб.
//
// Экран — компонент маршрута из дерева роутера (`component` в routes/*, чанки режет
// autoCodeSplitting, их догружает сам роутер при переходе). Рендерим его здесь, а не через
// <Outlet>: Outlet показывает только текущий match, а скрытым табам нужен их собственный.

export function TabHost({
  state,
  resets,
}: {
  state: TabsState;
  resets?: Partial<Record<Tab, number>>;
}) {
  return TABS.map((tab) => {
    const entry = state.entries[tab];
    if (entry === undefined) return null;
    const active = tab === state.active;
    return (
      <Activity key={tab} mode={active ? 'visible' : 'hidden'}>
        <TabPane tab={tab} entry={entry} active={active} reset={resets?.[tab] ?? 0} />
      </Activity>
    );
  });
}

function TabPane({
  tab,
  entry,
  active,
  reset,
}: {
  tab: Tab;
  entry: TabEntry;
  active: boolean;
  reset: number;
}) {
  const Screen = routeById(useRouter().routesById, entry.routeId)?.options.component;
  const instanceKey = `${entry.key}:${reset}`;
  const scrollRef = useMemo(() => createScrollMemoryRef(instanceKey), [instanceKey]);
  const pane = useMemo<PaneContextValue>(
    () => ({ tab, entry, active, scrollRef }),
    [tab, entry, active, scrollRef],
  );
  return (
    <div data-tab-pane={tab} className="absolute inset-0">
      <PaneProvider value={pane}>
        {/* Экземпляр экрана — по ключу записи: новый путь в табе — новый экран (tab-state.ts). */}
        <ScreenBoundary key={instanceKey} routeId={entry.routeId}>
          <Suspense fallback={null}>{Screen ? <Screen /> : null}</Suspense>
        </ScreenBoundary>
      </PaneProvider>
    </div>
  );
}

/** Маршрут по id из записи таба (там id — строка, а `routesById` типизирован по дереву). */
function routeById(routes: object, routeId: string): AnyRoute | undefined {
  return Object.hasOwn(routes, routeId) ? (routes as Record<string, AnyRoute>)[routeId] : undefined;
}

interface ScreenBoundaryProps {
  routeId: string;
  children: ReactNode;
}

/**
 * Сбой экрана (в том числе не загрузился его чанк) не роняет остальные табы и нав-бар. Экрана
 * ошибки на скриншотах нет: текст — наша заглушка до текста заказчика (TEXTS.md), строка —
 * на уровне пустого «Избранного» [9295] [уточнить].
 */
class ScreenBoundary extends Component<ScreenBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override componentDidCatch(error: unknown): void {
    report(`screen ${this.props.routeId}`, error);
  }

  override render(): ReactNode {
    return this.state.failed ? (
      <TabScreen>
        <EmptyState className="mt-236 px-10">{STATE_TEXTS.loadError}</EmptyState>
      </TabScreen>
    ) : (
      this.props.children
    );
  }
}
