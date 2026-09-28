import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { BootstrapResponse, Currency, MeSettingsResponse } from '@tema/contracts';
import { useState } from 'react';
import { bootstrapQueryKey, useBootstrap } from '../api/bootstrap.ts';
import { useApi } from '../api/catalog.ts';
import { ME_SETTINGS_PATH } from '../api/profile.ts';

// Валюта цен каталога RUB / KZT (PLAN §8.5) [9296]. Выбор сразу меняет валюту в данных старта:
// цены на всех экранах пересчитываются по курсу из bootstrap без новых запросов. Сохраняет её
// `PATCH /v1/me/settings` в `users.currency` — запросы по очереди (`scope`), при быстрых
// переключениях последнее нажатие и на сервере последнее. Не сохранилось — прежняя валюта
// и сообщение.

/** Ключ мутаций настроек пользователя. */
const SETTINGS_MUTATION = ['me', 'settings'] as const;

export interface CurrencySetting {
  currency: Currency;
  setCurrency: (currency: Currency) => void;
  /** Последнее сохранение не прошло: экран показывает сообщение. */
  failed: boolean;
  dismissFailure: () => void;
}

export function useCurrencySetting(): CurrencySetting {
  const api = useApi();
  const queryClient = useQueryClient();
  const currency = useBootstrap().data?.user.currency ?? 'RUB';
  const [failed, setFailed] = useState(false);

  const setUserCurrency = (next: Currency) =>
    queryClient.setQueryData<BootstrapResponse>(bootstrapQueryKey, (boot) =>
      boot === undefined || boot.user.currency === next
        ? boot
        : { ...boot, user: { ...boot.user, currency: next } },
    );

  const mutation = useMutation({
    mutationKey: SETTINGS_MUTATION,
    scope: { id: 'me-settings' },
    mutationFn: ({ currency: next }: { currency: Currency; previous: Currency }) =>
      api.request<MeSettingsResponse>(ME_SETTINGS_PATH, {
        method: 'PATCH',
        body: { currency: next },
      }),
    onError: (_error, { currency: next, previous }) => {
      // Откатываем, только если это нажатие последнее: более позднее решит само.
      const shown = queryClient.getQueryData<BootstrapResponse>(bootstrapQueryKey)?.user.currency;
      if (shown === next) setUserCurrency(previous);
      setFailed(true);
    },
    onSuccess: (settings) => {
      // Ответ сервера — только когда других нажатий в пути нет: иначе ползунок дёрнулся бы.
      if (queryClient.isMutating({ mutationKey: SETTINGS_MUTATION }) <= 1) {
        setUserCurrency(settings.currency);
      }
    },
  });

  return {
    currency,
    setCurrency: (next) => {
      if (next === currency) return;
      setFailed(false);
      // В том же обработчике нажатия: `onMutate` вызывается асинхронно, ползунок отставал бы.
      setUserCurrency(next);
      mutation.mutate({ currency: next, previous: currency });
    },
    failed,
    dismissFailure: () => setFailed(false),
  };
}
