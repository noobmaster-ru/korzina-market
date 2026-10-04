import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import type { AutorenewTerms } from '@tema/contracts';
import { AUTORENEW_CONSENT_TEXT } from '@tema/contracts/consent-texts';
import { Checkbox, Toast } from '@tema/ui';
import { SettingsScreen } from '@tema/ui/screens';
import { Suspense, useState } from 'react';
import {
  billingQuery,
  billingQueryKey,
  cancelAutorenew,
  enableAutorenew,
} from '../../api/billing.ts';
import { useBootstrap } from '../../api/bootstrap.ts';
import { useApi } from '../../api/catalog.ts';
import {
  formatCharge,
  formatDate,
  loadingView,
  subscriptionView,
} from '../../profile/billing-view.ts';
import { legalUrl } from '../../shell/legal-links.ts';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL, SETTINGS_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { ConfirmSheet, SuccessSheet } from '../../ui/sheets.tsx';

// Настройки подписки (PLAN §19 п. 65): отказ сохраняет оплаченный период;
// включение требует нового явного согласия, не создаёт платёж сейчас.
// Сумма, период и дата берутся из подписки и проверяются API перед сохранением согласия.

export function SettingsPage() {
  const screen = useScreen('/profile/settings');
  const { back, openPaywall } = useShell();
  const api = useApi();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const plan = useBootstrap().data?.payments.plan;
  const billing = useQuery(billingQuery(api));
  const [failed, setFailed] = useState<string>();
  const [accepted, setAccepted] = useState(false);
  const [renewalOffer, setRenewalOffer] = useState<{
    subscriptionId: string;
    terms: AutorenewTerms;
    last4: string;
  }>();

  const sheet = screen.active ? screen.search.sheet : undefined;
  const setSheet = (next: 'cancel' | 'cancelled' | 'renew' | 'renewed' | undefined) => {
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
      setFailed(SETTINGS_TEXTS.cancelFailed);
    },
  });

  const data = billing.data;
  // Фоновый refetch не меняет условия уже открытого подтверждения.
  const terms = renewalOffer?.terms;
  const enable = useMutation({
    mutationFn: () => {
      if (!accepted || renewalOffer == null || terms == null) {
        throw new Error('Необходимо подтвердить условия автопродления');
      }
      return enableAutorenew(api, renewalOffer.subscriptionId, terms);
    },
    onSuccess: (status) => {
      queryClient.setQueryData(billingQueryKey, status);
      setSheet('renewed');
      setAccepted(false);
    },
    onError: () => {
      setSheet(undefined);
      setAccepted(false);
      setFailed(SETTINGS_TEXTS.enableFailed);
      void queryClient.invalidateQueries({ queryKey: billingQueryKey });
    },
  });
  const subscription =
    data !== undefined
      ? subscriptionView(
          data,
          () => {
            setFailed(undefined);
            setSheet('cancel');
          },
          () => {
            setFailed(undefined);
            setAccepted(false);
            if (data.subscription_id == null || data.renewal_terms == null) return;
            setRenewalOffer({
              subscriptionId: data.subscription_id,
              terms: data.renewal_terms,
              last4: data.card?.last4 ?? '',
            });
            setSheet('renew');
          },
          openPaywall,
          cancel.isPending || enable.isPending,
        )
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
        <ConfirmSheet
          open={sheet === 'renew' && data?.can_enable_autorenew === true && terms != null}
          onOpenChange={(open) => {
            if (!open && !enable.isPending) {
              setSheet(undefined);
              setAccepted(false);
            }
          }}
          title={SETTINGS_TEXTS.renew.title}
          description={
            terms == null
              ? ''
              : SETTINGS_TEXTS.renew.description(
                  formatCharge({ amount: terms.amount, currency: 'RUB' }),
                  formatDate(terms.next_charge_at),
                  terms.period_days,
                  renewalOffer?.last4 ?? '',
                )
          }
          keepLabel={SETTINGS_TEXTS.renew.keep}
          confirmLabel={SETTINGS_TEXTS.enable}
          pending={enable.isPending}
          confirmDisabled={!accepted}
          primaryAction="confirm"
          consent={
            <Checkbox
              checked={accepted}
              disabled={enable.isPending}
              onChange={(event) => setAccepted(event.target.checked)}
            >
              {AUTORENEW_CONSENT_TEXT}.{' '}
              <a
                className="underline"
                href={`${legalUrl('offer')}#autopay`}
                target="_blank"
                rel="noopener noreferrer"
              >
                {SETTINGS_TEXTS.renew.terms}
              </a>
            </Checkbox>
          }
          onKeep={() => {
            setSheet(undefined);
            setAccepted(false);
          }}
          onConfirm={() => enable.mutate()}
        />
        <SuccessSheet
          open={sheet === 'renewed' && data?.auto_renew === true}
          onOpenChange={(open) => {
            if (!open) setSheet(undefined);
          }}
          title={SETTINGS_TEXTS.renew.done}
          description={SETTINGS_TEXTS.renew.scheduled(
            data?.next_charge_at == null ? '' : formatDate(data.next_charge_at),
          )}
          doneLabel={SETTINGS_TEXTS.done.ok}
          onDone={() => setSheet(undefined)}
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
        open={screen.active && failed !== undefined}
        onDismiss={() => setFailed(undefined)}
      >
        {failed}
      </Toast>
    </>
  );
}
