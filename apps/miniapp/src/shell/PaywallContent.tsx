import { useNavigate } from '@tanstack/react-router';
import { Toast } from '@tema/ui';
import { Suspense } from 'react';
import { useBootstrap } from '../api/bootstrap.ts';
import { formatPrice } from '../format.ts';
import { openLink } from '../platform/index.ts';
import { PAYWALL_TEXTS } from '../texts.ts';
import { PaywallSheet } from '../ui/sheets.tsx';
import { legalUrl } from './legal-links.ts';
import { usePaywallActions } from './paywall-actions.ts';
import type { TabEntry } from './tab-state.ts';

// Шторка оплаты и её действия (PLAN §6.2 «Шторка оплаты», решение 11; этап 5.5) — отдельный
// чанк: каркас (./Paywall.tsx) монтирует его с первым открытием `?sheet=payment` и держит до
// конца сеанса — после оплаты он ждёт возврата в приложение. Тариф, цены и способы оплаты — из
// bootstrap: `payments` там той же формы, что `paywall` в ответе 402 (§6.1 п. 2, §6.2 правило 5).
// Оплата — ./paywall-actions.ts: карта — форма email и согласий, если их ещё нет, затем
// `openLink('/pay/checkout?t=…')`; Stars — счёт и окно оплаты Telegram. Уведомления об исходе —
// Toast над нав-баром, он живёт и после закрытия шторки.

export default function PaywallContent({
  entry,
  open,
}: {
  entry: TabEntry | undefined;
  open: boolean;
}) {
  const boot = useBootstrap().data;
  const navigate = useNavigate();
  // Закрыли — экран без шторки: адрес таба без `?sheet=` (tab-state.ts), заменой записи.
  const close = () => {
    if (entry !== undefined) void navigate({ href: entry.href, replace: true });
  };
  const actions = usePaywallActions({ open, boot, close });

  const notice = (
    <Toast open={actions.notice !== undefined} onDismiss={actions.dismissNotice}>
      {actions.notice}
    </Toast>
  );
  if (boot === undefined) return notice;

  const { plan, methods } = boot.payments;
  const { consents } = PAYWALL_TEXTS;
  return (
    <>
      <Suspense fallback={null}>
        <PaywallSheet
          open={open}
          onOpenChange={(next) => {
            if (!next) close();
          }}
          title={plan.title}
          // Оплата в рублях и звёздах — независимо от валюты цен каталога (§8.5).
          price={formatPrice(plan.price_rub, 'RUB', null)}
          period={plan.period_label}
          methods={{ card: methods.includes('yookassa'), stars: methods.includes('stars') }}
          cardLabel={PAYWALL_TEXTS.card}
          starsLabel={PAYWALL_TEXTS.stars(plan.price_xtr)}
          checkoutForm={
            actions.formRequired
              ? {
                  emailLabel: PAYWALL_TEXTS.email.label,
                  emailPlaceholder: PAYWALL_TEXTS.email.placeholder,
                  ...(actions.emailError === undefined ? {} : { emailError: actions.emailError }),
                  offer: {
                    text: consents.offer.text,
                    linkText: consents.offer.link,
                    href: legalUrl('offer'),
                    after: consents.offer.after,
                  },
                  privacy: {
                    text: consents.privacy.text,
                    linkText: consents.privacy.link,
                    href: legalUrl('privacy'),
                  },
                }
              : undefined
          }
          note={PAYWALL_TEXTS.note}
          noteLink={{ text: PAYWALL_TEXTS.noteLink, href: legalUrl('offer') }}
          pending={actions.pending}
          onPay={actions.pay}
          onCheckoutSubmit={(data) => actions.submitCheckout(data.email)}
          // Документы — во внешнем браузере: Mini App остаётся открытым (§5.2).
          onOpenLink={(href) => {
            openLink(href);
          }}
        />
      </Suspense>
      {notice}
    </>
  );
}
