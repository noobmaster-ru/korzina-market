import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext } from '@tanstack/react-router';
import type { ApiClient } from '../api/client.ts';
import { validateSheetSearch } from '../navigation/search.ts';
import type { PlatformInfo } from '../platform/index.ts';
import { AppShell } from '../shell/AppShell.tsx';

export interface RouterContext {
  queryClient: QueryClient;
  api: ApiClient;
  platform: PlatformInfo;
}

// Каркас (этап 3.1): табы на <Activity> и нав-бар — shell/AppShell.tsx. Экраны маршрутов он
// рендерит сам, в панели своего таба, поэтому <Outlet> здесь нет (shell/TabHost.tsx).
export const Route = createRootRouteWithContext<RouterContext>()({
  // ?sheet= — на любом экране: шторка открывается поверх текущего (§5.1).
  validateSearch: validateSheetSearch,
  component: AppShell,
});
