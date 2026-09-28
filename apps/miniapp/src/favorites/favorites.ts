import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BootstrapResponse, FavoriteCounts, FavoritesSummary } from '@tema/contracts';
import { useMemo } from 'react';
import { isPaymentRequired } from '../api/access.ts';
import { bootstrapQueryKey, useBootstrap } from '../api/bootstrap.ts';
import { useApi } from '../api/catalog.ts';
import { type FavoriteKind, favoritesListKey } from '../api/favorites.ts';
import { useShell } from '../shell/shell-context.ts';

// Избранное (PLAN §6.1 п. 2, §6.2): товары и поставщики. Наборы id и счётчики живут в ответе
// bootstrap — сердца в общих кэшированных списках ставит клиент. Нажатие меняет сердце и бейдж
// сразу (оптимистично), запросы PUT/DELETE по одной записи идут строго по очереди: иначе при
// быстрых нажатиях «добавить» и «убрать» могли бы прийти на сервер в обратном порядке.
// Поставщики — только с доступом (§6.2): ответ 402 откатывает нажатие и открывает шторку оплаты.

/** Набор id вида в bootstrap. */
const IDS = {
  products: 'product_ids',
  suppliers: 'supplier_ids',
} as const satisfies Record<FavoriteKind, keyof FavoritesSummary>;

/** Общий префикс ключей мутаций избранного — и товаров, и поставщиков. */
const FAVORITES_MUTATIONS = ['favorites'] as const;

/** Bootstrap с записью `id` в избранном (`on`) или без неё; счётчики сдвигаются на 1. */
export function withFavorite(
  boot: BootstrapResponse,
  kind: FavoriteKind,
  id: string,
  on: boolean,
): BootstrapResponse {
  const { favorites } = boot;
  const ids = favorites[IDS[kind]];
  if (ids.includes(id) === on) return boot;
  const delta = on ? 1 : -1;
  const next: FavoritesSummary = {
    ...favorites,
    total: Math.max(0, favorites.total + delta),
  };
  next[IDS[kind]] = on ? [...ids, id] : ids.filter((favorite) => favorite !== id);
  next[kind] = Math.max(0, favorites[kind] + delta);
  return { ...boot, favorites: next };
}

/** Очередь запросов по записи: следующий уходит после ответа на предыдущий. */
const queues = new Map<string, Promise<unknown>>();

function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(key) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(task);
  queues.set(key, next);
  // Не `finally`: его промис повторяет отказ запроса и остался бы необработанным.
  const release = () => {
    if (queues.get(key) === next) queues.delete(key);
  };
  void next.then(release, release);
  return next;
}

export interface Favorites {
  isFavorite: (id: string) => boolean;
  toggle: (id: string) => void;
}

/**
 * Набор id избранного вида из bootstrap — по нему ставятся сердца и счётчики, по нему же экран
 * «Избранное» решает, какие карточки списка показать.
 */
export function useFavoriteIds(kind: FavoriteKind): ReadonlySet<string> {
  const ids = useBootstrap().data?.favorites[IDS[kind]];
  return useMemo(() => new Set(ids), [ids]);
}

function useFavorites(kind: FavoriteKind, onPaymentRequired?: () => void): Favorites {
  const api = useApi();
  const queryClient = useQueryClient();
  const favorites = useFavoriteIds(kind);

  const setBoot = (update: (boot: BootstrapResponse) => BootstrapResponse) =>
    queryClient.setQueryData<BootstrapResponse>(bootstrapQueryKey, (boot) =>
      boot === undefined ? boot : update(boot),
    );

  const mutation = useMutation({
    mutationKey: [...FAVORITES_MUTATIONS, kind, 'toggle'],
    mutationFn: ({ id, on }: { id: string; on: boolean }) =>
      enqueue(`${kind}:${id}`, () =>
        api.request<FavoriteCounts>(`/api/v1/favorites/${kind}/${encodeURIComponent(id)}`, {
          method: on ? 'PUT' : 'DELETE',
        }),
      ),
    // Откатываем только эту запись: снимок всего набора затёр бы соседние нажатия.
    onError: (error, { id, on }) => {
      setBoot((boot) => withFavorite(boot, kind, id, !on));
      // Доступ кончился, а данные старта ещё старые: поставщики закрыты (решение 5).
      if (isPaymentRequired(error)) onPaymentRequired?.();
    },
    onSuccess: (counts) => {
      // Счётчики сервера — только когда других изменений в пути нет (ни товаров, ни
      // поставщиков): иначе ответ на первое из двух быстрых нажатий на миг откатил бы бейдж.
      if (queryClient.isMutating({ mutationKey: FAVORITES_MUTATIONS }) <= 1) {
        setBoot((boot) => ({ ...boot, favorites: { ...boot.favorites, ...counts } }));
      }
    },
    // Список «Избранного» перечитается, когда его покажут снова (табы, «назад», поиск). Открытый
    // сейчас не трогаем: снятое там сердце оставляет карточку на месте — её можно вернуть, и сетка
    // не сдвигается под пальцем (у конкурента не видно; решение заказчика, §19 п. 45).
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: favoritesListKey(kind), refetchType: 'none' }),
  });

  return {
    isFavorite: (id) => favorites.has(id),
    toggle: (id) => {
      const on = !favorites.has(id);
      // Сердце и бейдж — в том же обработчике нажатия: `onMutate` React Query вызывается
      // асинхронно, и отклик отставал бы от тапа.
      setBoot((boot) => withFavorite(boot, kind, id, on));
      mutation.mutate({ id, on });
    },
  };
}

/** Избранные товары: без доступа тоже можно (§6.2). */
export function useProductFavorites(): Favorites {
  return useFavorites('products');
}

/** Избранные поставщики [9314, 9317, 9322]: только с доступом, 402 — шторка оплаты. */
export function useSupplierFavorites(): Favorites {
  const { openPaywall } = useShell();
  return useFavorites('suppliers', openPaywall);
}
