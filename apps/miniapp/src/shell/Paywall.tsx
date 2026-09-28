import { useNavigate } from '@tanstack/react-router';
import { Suspense, useState } from 'react';
import { useBootstrap } from '../api/bootstrap.ts';
import { formatPrice } from '../format.ts';
import { PAYWALL_TEXTS } from '../texts.ts';
import { PaywallSheet } from '../ui/sheets.tsx';
import type { TabEntry } from './tab-state.ts';

// Шторка оплаты (PLAN §6.2 «Шторка оплаты», решение 11; этап 3.8 — заглушка до этапа 5.5): одна на
// приложение, поверх любого экрана по `?sheet=payment` — кнопка «Оформить подписку» [9326] и ответ
// 402 закрытых разделов (контакты, поставщики, ассортимент). Тариф, цены и способы оплаты — из
// bootstrap: `payments` там той же формы, что `paywall` в ответе 402 (§6.1 п. 2, §6.2 правило 5).
// Оплата — этап 5.5: карта — форма email и согласий (`POST /v1/billing/checkout-data`), затем
// `openLink('/pay/checkout?t=…')`; Stars — `POST /v1/billing/stars/invoice` → `invoice.openUrl`.
// Пока кнопки способов ничего не делают [этап 5.5].

export function Paywall({ entry }: { entry: TabEntry | undefined }) {
  const boot = useBootstrap().data;
  const navigate = useNavigate();
  const open = entry?.search.sheet === 'payment';
  // Чанк шторок — с первым открытием (или раньше, `preloadSheets`), не при старте приложения.
  const [requested, setRequested] = useState(false);
  if (open && !requested) setRequested(true);
  if (!requested || boot === undefined) return null;

  const { plan, methods } = boot.payments;
  return (
    <Suspense fallback={null}>
      <PaywallSheet
        open={open}
        onOpenChange={(next) => {
          // Закрыли — экран без шторки: адрес таба без `?sheet=` (tab-state.ts), заменой записи.
          if (!next && entry !== undefined) void navigate({ href: entry.href, replace: true });
        }}
        title={plan.title}
        // Оплата в рублях и звёздах — независимо от валюты цен каталога (§8.5).
        price={formatPrice(plan.price_rub, 'RUB', null)}
        period={plan.period_label}
        methods={{ card: methods.includes('yookassa'), stars: methods.includes('stars') }}
        cardLabel={PAYWALL_TEXTS.card}
        starsLabel={PAYWALL_TEXTS.stars(plan.price_xtr)}
        note={PAYWALL_TEXTS.note}
      />
    </Suspense>
  );
}
