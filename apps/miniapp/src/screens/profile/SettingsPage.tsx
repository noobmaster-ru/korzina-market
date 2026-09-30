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
import { ConfirmSheet, SuccessSheet } from '../../ui/sheets.tsx';

// «Настройки» (PLAN §2.2, §8.1, §6.2 `/v1/billing`; этапы 5.6, 6.2) [9305, 9327, 9440–9444]:
// статус подписки — та же функция, что у B2 в боте, — и «Отменить подписку»: отказ от
// автосписаний по 376-ФЗ. Перед отменой — шторка «⚠️ Уверены, что хотите уйти?» [9441]:
// зелёная кнопка закрывает её, «Всё равно отменить» отключает автопродление, и приходит итог
// «Автопродление отключено» [9443] поверх экрана в новом состоянии [9444]. Шаг удержания со своей
// ценой [9442] не делаем (решение заказчика 30.09.2026). Шторки — `?sheet=cancel` и
// `?sheet=cancelled`, открываются и закрываются заменой записи. Провайдера сервер учитывает сам:
// ЮKassa — запрет в нашей БД, Stars — ещё и отмена у Telegram. Кнопки оплаты на экране нет
// [9327]: оплата — из SubscribeCard и по 402 [решение 11].

export function SettingsPage() {
  const screen = useScreen('/profile/settings');
  const { back } = useShell();
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const plan = useBootstrap().data?.payments.plan;
  const billing = useQuery(billingQuery(api));
  const [failed, setFailed] = useState(false);

  const sheet = screen.active ? screen.search.sheet : undefined;
  const setSheet = (next: 'cancel' | 'cancelled' | undefined) => {
    void navigate({
      to: '/profile/settings',
      search: (prev) => ({ ...prev, sheet: next }),
      replace: true,
    });
  };

  const cancel = useMutation({
    mutationFn: () => cancelAutorenew(api),
    onSuccess: (status) => {
      queryClient.setQueryData(billingQueryKey, status);
      setSheet('cancelled');
    },
    onError: () => {
      setSheet(undefined);
      setFailed(true);
    },
  });

  const data = billing.data;
  const subscription =
    data !== undefined
      ? subscriptionView(data, () => {
          setFailed(false);
          setSheet('cancel');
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
          open={sheet === 'cancel'}
          onOpenChange={(open) => {
            if (!open && !cancel.isPending) setSheet(undefined);
          }}
          title={SETTINGS_TEXTS.confirm.title}
          description={SETTINGS_TEXTS.confirm.description}
          keepLabel={SETTINGS_TEXTS.confirm.keep}
          confirmLabel={SETTINGS_TEXTS.confirm.confirm}
          pending={cancel.isPending}
          onKeep={() => setSheet(undefined)}
          onConfirm={() => cancel.mutate()}
        />
        <SuccessSheet
          // Итог — только когда отмена прошла: по ссылке `?sheet=cancelled` без неё шторки нет.
          open={sheet === 'cancelled' && data !== undefined && !data.auto_renew}
          onOpenChange={(open) => {
            if (!open) setSheet(undefined);
          }}
          title={SETTINGS_TEXTS.done.title}
          description={SETTINGS_TEXTS.done.description(
            data?.access_until == null ? '' : formatDate(data.access_until),
          )}
          doneLabel={SETTINGS_TEXTS.done.ok}
          onDone={() => setSheet(undefined)}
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
