import { useNavigate, useRouter, useRouterState } from '@tanstack/react-router';
import { BottomNav } from '@tema/ui';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useBootstrap } from '../api/bootstrap.ts';
import { parentPath, TAB_ROOTS, type Tab } from '../navigation/tabs.ts';
import { NAV_LABELS } from '../texts.ts';
import { removeBootSkeleton } from './boot.ts';
import { useKeyboardInset } from './keyboard.ts';
import { Paywall } from './Paywall.tsx';
import { ShellProvider } from './shell-context.ts';
import { TabHost } from './TabHost.tsx';
import { applyScreen, INITIAL_TABS_STATE, type TabsState } from './tab-state.ts';

// Каркас Mini App (PLAN §5.1, этап 3.1): панели табов и нав-бар. Слои — шкала z-index §5.1
// (токены z-*): закреплённая полоса поиска главной `z-sticky` 30 — внутри скролла экрана, нав-бар
// `z-nav` 40; шторки (BottomSheet) порталом в body — подложка `z-backdrop` 50 и шторка `z-sheet`
// 60 поверх нав-бара [9303, 9320]. Корень каркаса — `fixed` без z-index: его слой ниже шторок.

/** Нав-бар — в 16 px от низа вьюпорта (§5.1, §12.5), с клавиатурой — в 16 px над ней [9319]. */
const NAV_GAP = 16;
/** Предел ожидания прыжка «назад»: вдруг история не ответит (записи уже нет). */
const BACK_SETTLE_MS = 1000;

export function AppShell() {
  const bootstrap = useBootstrap();
  const tabs = useTabsState();
  const [tabResets, setTabResets] = useState<Partial<Record<Tab, number>>>({});
  const keyboard = useKeyboardInset();
  const navigate = useNavigate();
  const router = useRouter();

  // Скелетон главной из index.html (§5.3) закрывает каркас, пока экран без данных старта: он
  // уходит в том же кадре, где экран их получил, — или ошибку, или без Telegram (запроса нет),
  // или без сети (React Query поставил запрос на паузу до её возвращения).
  const started =
    tabs.active !== undefined &&
    (bootstrap.status !== 'pending' || bootstrap.fetchStatus !== 'fetching');
  useLayoutEffect(() => {
    if (started) removeBootSkeleton();
  }, [started]);

  // Действия каркаса стабильны: экраны (и скрытые табы) не перерисовываются на каждом переходе.
  const latest = useRef(tabs);
  useLayoutEffect(() => {
    latest.current = tabs;
  });
  // Прыжок «назад» ещё не разрешён роутером: второе нажатие считало бы от той же записи и
  // проскочило бы дальше. Сбрасывается новым местом (tabs — одно на запись) или по таймеру.
  const goingBack = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useLayoutEffect(() => {
    clearTimeout(goingBack.current);
    goingBack.current = undefined;
  }, [tabs]);
  const shell = useMemo(() => {
    const selectTab = (tab: Tab) => {
      const { active, entries } = latest.current;
      const entry = entries[tab];
      if (tab !== active) {
        // Таб открывается там, где его оставили: экран и прокрутка целы (§5.1).
        void navigate({ href: entry?.href ?? TAB_ROOTS[tab] });
      } else {
        // PLAN §5.1/§6.5.12: повторный тап сбрасывает и корень, включая локальный ввод и скролл.
        void navigate({ href: TAB_ROOTS[tab] }).then(() => {
          setTabResets((resets) => ({ ...resets, [tab]: (resets[tab] ?? 0) + 1 }));
        });
      }
    };
    const back = () => {
      const { active, entries, back: targets } = latest.current;
      const entry = active === undefined ? undefined : entries[active];
      if (entry === undefined || goingBack.current !== undefined) return;
      goingBack.current = setTimeout(() => {
        goingBack.current = undefined;
      }, BACK_SETTLE_MS);
      const target = targets[entry.key];
      if (target !== undefined && target.index < entry.index) {
        router.history.go(target.index - entry.index);
      } else {
        void navigate({ href: parentPath(entry.pathname), replace: true });
      }
    };
    const openPaywall = () => {
      const { active, entries } = latest.current;
      const entry = active === undefined ? undefined : entries[active];
      if (entry === undefined) return;
      // Адрес экрана без шторки (tab-state.ts) + `sheet=payment`: другие шторки она заменяет.
      const separator = entry.href.includes('?') ? '&' : '?';
      void navigate({ href: `${entry.href}${separator}sheet=payment`, replace: true });
    };
    return { selectTab, back, openPaywall };
  }, [navigate, router]);

  return (
    <ShellProvider value={shell}>
      <div className="fixed inset-0 overflow-hidden">
        <TabHost state={tabs} resets={tabResets} />
        <Paywall entry={tabs.active === undefined ? undefined : tabs.entries[tabs.active]} />
        <BottomNav
          active={tabs.active ?? 'home'}
          // Бейдж — товары + поставщики в избранном [9321/9322] (§6.1 п. 2).
          favoritesCount={bootstrap.data?.favorites.total ?? 0}
          labels={NAV_LABELS}
          onSelect={shell.selectTab}
          bottomOffset={NAV_GAP + keyboard}
        />
      </div>
    </ShellProvider>
  );
}

/**
 * Состояние табов из разрешённого роутером места: пересчитывается один раз на каждую запись
 * истории и её адрес (правка `?q=` с replace — тоже переход).
 */
function useTabsState(): TabsState {
  const matches = useRouterState({ select: (state) => state.matches });
  const location = useRouterState({ select: (state) => state.resolvedLocation });
  const [seen, setSeen] = useState<{ id: string | undefined; tabs: TabsState }>({
    id: undefined,
    tabs: INITIAL_TABS_STATE,
  });
  const leaf = matches.at(-1);
  if (leaf === undefined || location === undefined) {
    return seen.tabs;
  }
  const key = location.state.__TSR_key ?? location.state.key ?? location.href;
  const id = `${key} ${location.href}`;
  if (seen.id === id) {
    return seen.tabs;
  }
  const tabs = applyScreen(seen.tabs, {
    key,
    index: location.state.__TSR_index ?? 0,
    routeId: leaf.routeId,
    pathname: location.pathname,
    searchStr: location.searchStr,
    params: leaf.params as Record<string, unknown>,
    search: leaf.search as Record<string, unknown>,
    // notFound из params.parse помечает match /$tab, путь без маршрута — корень (_notFound).
    notFound: matches.some((match) => match.status === 'notFound' || match._notFound === true),
  });
  // Состояние, вычисляемое из пропсов прошлого рендера (react.dev: «Storing information from
  // previous renders»): React сразу перерисует с новым значением, до коммита.
  setSeen({ id, tabs });
  return tabs;
}
