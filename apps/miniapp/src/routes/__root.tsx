import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Outlet } from '@tanstack/react-router';
import { useBootstrap } from '../api/bootstrap.ts';
import type { ApiClient } from '../api/client.ts';
import { validateSheetSearch } from '../navigation/search.ts';
import type { PlatformInfo } from '../platform/index.ts';

export interface RouterContext {
  queryClient: QueryClient;
  api: ApiClient;
  platform: PlatformInfo;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  // ?sheet= — на любом экране: шторка открывается поверх текущего (§5.1).
  validateSearch: validateSheetSearch,
  component: RootLayout,
});

// Каркас с BottomNav и табами на <Activity> — этап 3.1.
function RootLayout() {
  // Этап 0: результат bootstrap просто доступен приложению, без UI.
  useBootstrap();
  return <Outlet />;
}
