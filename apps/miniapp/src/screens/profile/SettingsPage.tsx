import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { Toast } from '@tema/ui';
import { SettingsScreen } from '@tema/ui/screens';
import { Suspense, useState } from 'react';
import { billingQuery, billingQueryKey, cancelAutorenew } from '../../api/billing.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { useApi } from '../../api/catalog.ts';
import { formatDate, loadingView, subscriptionView } from '../../profile/billing-view.ts';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL, SETTINGS_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { ConfirmSheet } from '../../ui/sheets.tsx';

// «Настройки» (PLAN §2.2, §8.1, §6.2 `/v1/billing`; этап 5.6) [9305, 9327]: статус подписки — та
// же функция, что у B2 в боте, — и «Отменить подписку»: отказ от автосписаний по 376-ФЗ. Перед
// отменой — подтверждение (решение заказчика 29.09.2026: включить автопродление обратно можно
// только новой оплатой), шторка `?sheet=cancel` открывается и закрывается заменой записи.
// Провайдер сервер учитывает сам: ЮKassa — запрет в нашей БД, Stars — ещё и отмена у Telegram.
// Кнопки оплаты на экране нет [9327]: оплата — из SubscribeCard и по 402 [решение 11].

export function SettingsPage() {
  const screen = useScreen('/profile/settings');
  const { back } = useShell();
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const plan = useBootstrap().data?.payments.plan;
  const billing = useQuery(billingQuery(api));
  const [failed, setFailed] = useState(false);

  const confirmOpen = screen.active && screen.search.sheet === 'cancel';
  const setConfirm = (open: boolean) => {
    void navigate({
      to: '/profile/settings',
      search: (prev) => ({ ...prev, sheet: open ? 'cancel' : undefined }),
      replace: true,
    });
  };

  const cancel = useMutation({
    mutationFn: () => cancelAutorenew(api),
    onSuccess: (status) => {
      queryClient.setQueryData(billingQueryKey, status);
      setConfirm(false);
    },
    onError: () => {
      setConfirm(false);
      setFailed(true);
    },
  });

  const data = billing.data;
  const subscription =
    data !== undefined
      ? subscriptionView(data, () => {
          setFailed(false);
          setConfirm(true);
        })
      : billing.isPending
        ? loadingView(plan?.title ?? '')
        : undefined;

  return (
    <>
      <SettingsScreen
        ref={screen.scrollRef}
        title={SETTINGS_TEXTS.title}
        backLabel={BACK_LABEL}
        onBack={back}
        busy={billing.isPending}
        subscription={subscription}
        stateText={billing.isError && data === undefined ? errorText(billing.error) : undefined}
        note={SETTINGS_TEXTS.note}
      />
      <Suspense fallback={null}>
        <ConfirmSheet
          open={confirmOpen}
          onOpenChange={(open) => {
            if (!open) setConfirm(false);
          }}
          title={SETTINGS_TEXTS.confirm.title}
          description={SETTINGS_TEXTS.confirm.description(
            data?.access_until == null ? '' : formatDate(data.access_until),
          )}
          confirmLabel={SETTINGS_TEXTS.confirm.confirm}
          cancelLabel={SETTINGS_TEXTS.confirm.keep}
          pending={cancel.isPending}
          onConfirm={() => cancel.mutate()}
          onCancel={() => setConfirm(false)}
        />
      </Suspense>
      <Toast
        // Только у видимого экрана.
        open={screen.active && failed}
        onDismiss={() => setFailed(false)}
      >
        {SETTINGS_TEXTS.cancelFailed}
      </Toast>
    </>
  );
}
