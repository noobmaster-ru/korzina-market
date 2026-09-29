import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { BootstrapResponse, CheckoutResponse } from '@tema/contracts';
import { useEffect, useRef, useState } from 'react';
import { hasAccessNow } from '../api/access.ts';
import {
  checkoutQueryKey,
  requestCheckout,
  requestStarsInvoice,
  saveCheckoutData,
} from '../api/billing.ts';
import { bootstrapQueryKey } from '../api/bootstrap.ts';
import { useApi } from '../api/catalog.ts';
import { ApiError } from '../api/client.ts';
import { onAppResume, openInvoice, openLink } from '../platform/index.ts';
import { PAYWALL_TEXTS } from '../texts.ts';

// Действия шторки оплаты (PLAN §6.2 «Шторка оплаты», §8.3 п. 1 и 3, §8.4 п. 1; этап 5.5):
// - карта: ссылку редиректора (`POST /v1/billing/checkout`) шторка берёт заранее, пока открыта, и
//   по тапу открывает синхронно — окно жеста у `openLink` (§5.2). Не успела — запрос по тапу, до
//   10 с Android ещё откроет. Нет email или согласий — сначала форма (`checkout-data`);
// - Stars: счёт (`POST /v1/billing/stars/invoice`) → окно оплаты Telegram;
// - после оплаты доступ обновляет повторный bootstrap: при возврате в приложение (из браузера
//   после карты) и несколько раз после окна Stars, пока worker применяет оплату. Исход на клиенте
//   оплатой не считается — источник истины у сервера.

export type PaywallMethod = 'card' | 'stars';

export interface PaywallActions {
  /** Идёт запрос или открыто окно оплаты этим способом. */
  readonly pending: PaywallMethod | undefined;
  /** Нужна форма email и согласий перед оплатой картой. */
  readonly formRequired: boolean;
  readonly emailError: string | undefined;
  /** Текст уведомления об исходе нажатия. */
  readonly notice: string | undefined;
  dismissNotice(): void;
  pay(method: PaywallMethod): void;
  submitCheckout(email: string): void;
}

/** Ссылку, которой осталось жить меньше, не открываем — берём новую. */
const LINK_MIN_TTL_MS = 60_000;
/** Опрос bootstrap после окна Stars: worker применяет оплату за секунды. */
const STARS_POLL_MS = [2_000, 5_000, 10_000, 20_000, 40_000] as const;
/** Минимальная проверка формата: остальное скажет API (400). */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const linkAlive = (
  response: CheckoutResponse | undefined,
): response is CheckoutResponse & {
  status: 'ready';
} => response?.status === 'ready' && Date.parse(response.expires_at) - Date.now() > LINK_MIN_TTL_MS;

export function usePaywallActions(options: {
  readonly open: boolean;
  readonly boot: BootstrapResponse | undefined;
  /** Закрыть шторку: доступ появился, пока она открыта. */
  readonly close: () => void;
}): PaywallActions {
  const { open, boot } = options;
  const api = useApi();
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<PaywallMethod | undefined>();
  const [emailError, setEmailError] = useState<string | undefined>();
  const [notice, setNotice] = useState<string | undefined>();
  // API ответил «нужна форма», хотя данные старта говорили иначе (новая версия документа).
  const [formDemanded, setFormDemanded] = useState(false);
  const formRequired = (boot?.payments.email_form_required ?? false) || formDemanded;
  const cardEnabled = boot?.payments.methods.includes('yookassa') ?? false;
  const hasAccess = boot !== undefined && hasAccessNow(boot.access);

  useQuery({
    queryKey: checkoutQueryKey,
    queryFn: ({ signal }) => requestCheckout(api, signal),
    enabled: open && cardEnabled && !formRequired && !hasAccess,
    staleTime: (query) => {
      const data = query.state.data;
      return data?.status === 'ready'
        ? Math.max(0, Date.parse(data.expires_at) - Date.now() - LINK_MIN_TTL_MS)
        : 0;
    },
  });

  // Оплата начата: ждём её исхода — bootstrap при возврате в приложение и опрос после Stars.
  const awaiting = useRef(false);
  const polls = useRef<ReturnType<typeof setTimeout>[]>([]);
  const refreshAccess = () =>
    queryClient.refetchQueries({ queryKey: bootstrapQueryKey }, { cancelRefetch: false });
  const stopPolling = () => {
    for (const timer of polls.current.splice(0)) clearTimeout(timer);
  };

  useEffect(
    () =>
      onAppResume(() => {
        if (!awaiting.current) return;
        void queryClient.refetchQueries({ queryKey: bootstrapQueryKey }, { cancelRefetch: false });
      }),
    [queryClient],
  );
  useEffect(() => {
    const timers = polls.current;
    return () => {
      for (const timer of timers.splice(0)) clearTimeout(timer);
    };
  }, []);

  // Доступ появился, пока шторка открыта (оплата прошла) — закрываем её; ждать больше нечего.
  const closeRef = useRef(options.close);
  closeRef.current = options.close;
  const hadAccess = useRef(hasAccess);
  useEffect(() => {
    if (hasAccess && !hadAccess.current) {
      awaiting.current = false;
      stopPolling();
      if (open) closeRef.current();
    }
    hadAccess.current = hasAccess;
  }, [hasAccess, open]);

  const launchCard = (url: string) => {
    // Синхронно в обработчике тапа (или до 10 с после него): иначе Android ссылку не откроет.
    if (!openLink(new URL(url, window.location.origin).href)) {
      setNotice(PAYWALL_TEXTS.notices.failed);
      return;
    }
    awaiting.current = true;
  };

  const onCheckout = (response: CheckoutResponse) => {
    switch (response.status) {
      case 'ready':
        launchCard(response.url);
        return;
      case 'form_required':
        setFormDemanded(true);
        return;
      case 'already_subscribed':
        setNotice(PAYWALL_TEXTS.notices.alreadySubscribed);
        void refreshAccess();
        return;
      case 'unavailable':
        setNotice(PAYWALL_TEXTS.notices.cardUnavailable);
    }
  };

  const fetchCheckout = () =>
    queryClient.fetchQuery({
      queryKey: checkoutQueryKey,
      queryFn: ({ signal }) => requestCheckout(api, signal),
      staleTime: 0,
    });

  const payCard = () => {
    // Из кэша, а не из прошлого рендера: React Query сообщает компоненту о данных с задержкой.
    const link = queryClient.getQueryData<CheckoutResponse>(checkoutQueryKey);
    if (linkAlive(link)) {
      launchCard(link.url);
      return;
    }
    setPending('card');
    fetchCheckout()
      .then(onCheckout, () => setNotice(PAYWALL_TEXTS.notices.failed))
      .finally(() => setPending(undefined));
  };

  const payStars = async () => {
    setPending('stars');
    try {
      const invoice = await requestStarsInvoice(api);
      if (invoice.status === 'already_subscribed') {
        setNotice(PAYWALL_TEXTS.notices.alreadySubscribed);
        void refreshAccess();
        return;
      }
      if (invoice.status === 'unavailable') {
        setNotice(PAYWALL_TEXTS.notices.starsUnavailable);
        return;
      }
      const result = await openInvoice(invoice.url);
      if (result === 'paid' || result === 'pending') {
        awaiting.current = true;
        stopPolling();
        polls.current.push(
          ...STARS_POLL_MS.map((delay) =>
            setTimeout(() => {
              if (awaiting.current) void refreshAccess();
            }, delay),
          ),
        );
      } else if (result === 'failed') {
        setNotice(PAYWALL_TEXTS.notices.starsFailed);
      } else if (result === 'unavailable') {
        setNotice(PAYWALL_TEXTS.notices.starsUnavailable);
      }
    } catch {
      setNotice(PAYWALL_TEXTS.notices.failed);
    } finally {
      setPending(undefined);
    }
  };

  const submitCheckout = async (email: string) => {
    if (!EMAIL.test(email)) {
      setEmailError(PAYWALL_TEXTS.email.invalid);
      return;
    }
    setEmailError(undefined);
    setPending('card');
    try {
      const paywall = await saveCheckoutData(api, email);
      queryClient.setQueryData<BootstrapResponse>(bootstrapQueryKey, (current) =>
        current === undefined ? current : { ...current, payments: paywall },
      );
      setFormDemanded(false);
      onCheckout(await fetchCheckout());
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) {
        setEmailError(PAYWALL_TEXTS.email.invalid);
      } else {
        setNotice(PAYWALL_TEXTS.notices.failed);
      }
    } finally {
      setPending(undefined);
    }
  };

  return {
    pending,
    formRequired,
    emailError,
    notice,
    dismissNotice: () => setNotice(undefined),
    pay: (method) => {
      if (pending !== undefined) return;
      setNotice(undefined);
      if (method === 'card') payCard();
      else void payStars();
    },
    submitCheckout: (email) => {
      if (pending !== undefined) return;
      setNotice(undefined);
      void submitCheckout(email);
    },
  };
}
