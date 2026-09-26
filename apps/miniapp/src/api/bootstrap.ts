import { queryOptions, useQuery } from '@tanstack/react-query';
import { rootRouteId, useRouteContext } from '@tanstack/react-router';
import type { ApiClient } from './client.ts';

export const bootstrapQueryKey = ['bootstrap'] as const;

/**
 * Данные старта (§6.1 п. 2) живут весь сеанс: сессию продлевает сам API-клиент, а на 401
 * он же повторяет bootstrap и кладёт свежий ответ в кэш (onBootstrap в main.tsx).
 */
export function bootstrapQueryOptions(api: ApiClient) {
  return queryOptions({
    queryKey: bootstrapQueryKey,
    queryFn: () => api.bootstrap(),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  });
}

/** Результат bootstrap для компонентов. Вне Telegram (нет initData) запрос не выполняется. */
export function useBootstrap() {
  const { api, platform } = useRouteContext({ from: rootRouteId });
  return useQuery({
    ...bootstrapQueryOptions(api),
    enabled: platform.rawInitData !== undefined,
  });
}
