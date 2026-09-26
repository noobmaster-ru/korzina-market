import {
  createRouter,
  parseSearchWith,
  type RouterHistory,
  stringifySearchWith,
} from '@tanstack/react-router';
import type { RouterContext } from './routes/__root.tsx';
import { routeTree } from './routeTree.gen.ts';

/**
 * Роутер создаётся только после launchPlatform(): до этого launch params ещё во фрагменте
 * URL, а tma.js кэширует их в sessionStorage при init() (§5.1, §5.2). History — браузерная,
 * не hash.
 */
export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context,
    ...(history ? { history } : {}),
    // Search-параметры — простые строки: `?q=iphone` вместо JSON-кодирования по умолчанию
    // (`?q=%22123%22` для запроса «123»). Числа и boolean валидаторы приводят к строке.
    parseSearch: parseSearchWith((value) => value),
    stringifySearch: stringifySearchWith(JSON.stringify),
    // Экран «не найдено» не проектировался [уточнить]; до этапа 3 — пусто, без чужого текста.
    defaultNotFoundComponent: () => null,
  });
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
