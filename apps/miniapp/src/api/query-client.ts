import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './client.ts';

/** Ответы 4xx повторять бессмысленно (401 клиент уже обработал сам); сеть и 5xx — до 2 раз. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
    return false;
  }
  return failureCount < 2;
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: shouldRetry },
    },
  });
}
