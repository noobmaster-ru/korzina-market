import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BootstrapResponse, FavoriteCounts } from '@tema/contracts';
import { useMemo } from 'react';
import { bootstrapQueryKey, useBootstrap } from '../api/bootstrap.ts';
import { useApi } from '../api/catalog.ts';

// Избранные товары (PLAN §6.1 п. 2, §6.2): набор id и счётчики живут в ответе bootstrap —
// сердца в общих кэшированных списках ставит клиент. Нажатие меняет сердце и бейдж сразу
// (оптимистично), запросы PUT/DELETE по одному товару идут строго по очереди: иначе при быстрых
// нажатиях «добавить» и «убрать» могли бы прийти на сервер в обратном порядке.

const FAVORITES_MUTATION_KEY = ['favorites', 'products', 'toggle'] as const;

/** Списки избранного (экран «Избранное», этап 3.6) — перечитать после изменения. */
export const favoriteProductsListKey = ['favorites', 'products', 'list'] as const;

/** Bootstrap с товаром `id` в избранном (`on`) или без него; счётчики сдвигаются на 1. */
export function withProductFavorite(
  boot: BootstrapResponse,
  id: string,
  on: boolean,
): BootstrapResponse {
  const { favorites } = boot;
  if (favorites.product_ids.includes(id) === on) return boot;
  const delta = on ? 1 : -1;
  return {
    ...boot,
    favorites: {
      ...favorites,
      product_ids: on
        ? [...favorites.product_ids, id]
        : favorites.product_ids.filter((favorite) => favorite !== id),
      products: Math.max(0, favorites.products + delta),
      total: Math.max(0, favorites.total + delta),
    },
  };
}

/** Очередь запросов по товару: следующий уходит после ответа на предыдущий. */
const queues = new Map<string, Promise<unknown>>();

function enqueue<T>(id: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(id) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  queues.set(id, next);
  // Не `finally`: его промис повторяет отказ запроса и остался бы необработанным.
  const release = () => {
    if (queues.get(id) === next) queues.delete(id);
  };
  void next.then(release, release);
  return next;
}

export interface ProductFavorites {
  isFavorite: (id: string) => boolean;
  toggle: (id: string) => void;
}

export function useProductFavorites(): ProductFavorites {
  const api = useApi();
  const queryClient = useQueryClient();
  const productIds = useBootstrap().data?.favorites.product_ids;
  const favorites = useMemo(() => new Set(productIds), [productIds]);

  const setBoot = (update: (boot: BootstrapResponse) => BootstrapResponse) =>
    queryClient.setQueryData<BootstrapResponse>(bootstrapQueryKey, (boot) =>
      boot === undefined ? boot : update(boot),
    );

  const mutation = useMutation({
    mutationKey: FAVORITES_MUTATION_KEY,
    mutationFn: ({ id, on }: { id: string; on: boolean }) =>
      enqueue(id, () =>
        api.request<FavoriteCounts>(`/api/v1/favorites/products/${encodeURIComponent(id)}`, {
          method: on ? 'PUT' : 'DELETE',
        }),
      ),
    // Откатываем только этот товар: снимок всего набора затёр бы соседние нажатия.
    onError: (_error, { id, on }) => setBoot((boot) => withProductFavorite(boot, id, !on)),
    onSuccess: (counts) => {
      // Счётчики сервера — только когда других изменений в пути нет: иначе ответ на первое из
      // двух быстрых нажатий на миг откатил бы бейдж.
      if (queryClient.isMutating({ mutationKey: FAVORITES_MUTATION_KEY }) <= 1) {
        setBoot((boot) => ({ ...boot, favorites: { ...boot.favorites, ...counts } }));
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: favoriteProductsListKey }),
  });

  return {
    isFavorite: (id) => favorites.has(id),
    toggle: (id) => {
      const on = !favorites.has(id);
      // Сердце и бейдж — в том же обработчике нажатия: `onMutate` React Query вызывается
      // асинхронно, и отклик отставал бы от тапа.
      setBoot((boot) => withProductFavorite(boot, id, on));
      mutation.mutate({ id, on });
    },
  };
}
