import type { BillingStatusDto } from '@tema/contracts';
import type { SettingsSubscription } from '@tema/ui/screens';
import { formatPrice } from '../format.ts';
import { SETTINGS_TEXTS } from '../texts.ts';

// Карточка подписки в «Настройках» (PLAN §8.1 «Экран «Настройки» по состояниям»; этапы 5.6, 6.2):
// статус из `GET /v1/billing` — та же `billingStatus`, что у B2 в боте, — в строки [9305, 9327,
// 9440, 9444]. Состояния без эталона (триал, `past_due`, Stars) — по таблице §8.1 из тех же
// частей [ждём скрин]. Лежит отдельно от format.ts: он в стартовом чанке, а «Настройки» — нет.

const NBSP = ' ';

/**
 * Дата «26 октября 2026» [9305] — `Intl.DateTimeFormat('ru-RU')` в часовом поясе Europe/Moscow
 * (§7.2 «Техника» [уточнить]). `Intl` дописывает «г.» — у конкурента его нет.
 */
const DATE = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});

export function formatDate(iso: string): string {
  return DATE.format(new Date(iso)).replace(/\s*г\.$/, '');
}

const PLURAL = new Intl.PluralRules('ru-RU');
const DAY_FORMS: Record<Intl.LDMLPluralRule, string> = {
  zero: 'дней',
  one: 'день',
  two: 'дня',
  few: 'дня',
  many: 'дней',
  other: 'дня',
};

/** «Осталось — 29 дней» [9305]: целые сутки (floor, §7.2). */
export function formatDays(days: number): string {
  return `${days}${NBSP}${DAY_FORMS[PLURAL.select(days)]}`;
}

const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/** Сумма: «499 ₽» [9305] или «299 ⭐» у подписки звёздами (§8.4). */
export function formatCharge(charge: {
  readonly amount: number;
  readonly currency: 'RUB' | 'XTR';
}): string {
  return charge.currency === 'XTR'
    ? `${NUMBER.format(charge.amount)}${NBSP}⭐`
    : formatPrice(charge.amount, 'RUB', null);
}

/** Карточка по статусу; `onCancel` — «Отменить подписку» (есть только с автопродлением). */
export function subscriptionView(
  billing: BillingStatusDto,
  onCancel: () => void,
  onEnable: () => void,
  onSubscribe: () => void,
  disabled = false,
): SettingsSubscription {
  const T = SETTINGS_TEXTS;
  const { plan } = billing;
  const caption = plan.title;
  if (billing.status === 'inactive' || billing.access_until === null) {
    return {
      caption,
      status: { text: T.chips.inactive, variant: 'neutral' },
      title: T.noAccess.title,
      description: T.noAccess.description,
      rows: [
        { icon: 'calendar', label: T.rows.paidUntil, value: T.values.noPeriod },
        { icon: 'renew', label: T.rows.autoRenew, value: T.values.off },
        { icon: 'renew', label: T.rows.nextCharge, value: T.values.notScheduled },
      ],
      plaque: T.plaque,
      action: { label: T.subscribe, onClick: onSubscribe, disabled },
    };
  }
  const until = formatDate(billing.access_until);
  const left = formatDays(billing.days_left);
  if (billing.status === 'trial') {
    // Бесплатный месяц (§8.1): тариф после него, без строки списания, плашка как на 9327.
    return {
      caption,
      status: { text: T.chips.trial, variant: 'success' },
      price: formatCharge({ amount: plan.price_rub, currency: 'RUB' }),
      period: plan.period_label,
      rows: [
        { icon: 'calendar', label: T.rows.accessUntil, value: until },
        { icon: 'clock', label: T.rows.left, value: left },
        { icon: 'renew', label: T.rows.autoRenew, value: T.values.off },
      ],
      plaque: T.plaque,
    };
  }
  const status =
    billing.status === 'past_due'
      ? ({ text: T.chips.pastDue, variant: 'neutral' } as const)
      : ({ text: T.chips.paid, variant: 'success' } as const);
  if (!billing.auto_renew) {
    // Автопродление отключено [9444]: на месте цены — «Доступ активен», плашка вместо кнопки.
    return {
      caption,
      status,
      headline: T.active,
      rows: [
        { icon: 'calendar', label: T.rows.accessUntil, value: until },
        { icon: 'clock', label: T.rows.left, value: left },
        { icon: 'renew', label: T.rows.autoRenew, value: T.values.off },
        { icon: 'renew', label: T.rows.nextCharge, value: T.values.notScheduled },
      ],
      plaque: T.plaqueCanceled(until),
      action: {
        label: billing.can_enable_autorenew ? T.enable : T.subscribe,
        onClick: billing.can_enable_autorenew ? onEnable : onSubscribe,
        disabled,
      },
    };
  }
  // Оплачено или идут повторы списания: цена — зафиксированная у подписки (сумма следующего
  // списания), без неё — тариф в валюте провайдера.
  const price =
    billing.next_charge_amount ??
    (billing.provider === 'stars'
      ? { amount: plan.price_xtr, currency: 'XTR' as const }
      : { amount: plan.price_rub, currency: 'RUB' as const });
  const nextCharge =
    billing.next_charge_at !== null && billing.next_charge_amount !== null
      ? `${formatDate(billing.next_charge_at)}, ${formatCharge(billing.next_charge_amount)}`
      : T.values.notScheduled;
  return {
    caption,
    status,
    price: formatCharge(price),
    period: plan.period_label,
    rows: [
      { icon: 'calendar', label: T.rows.accessUntil, value: until },
      { icon: 'clock', label: T.rows.left, value: left },
      { icon: 'renew', label: T.rows.autoRenew, value: T.values.on },
      { icon: 'renew', label: T.rows.nextCharge, value: nextCharge },
    ],
    action: { label: T.cancel, onClick: onCancel, disabled },
  };
}

/** Пока статус грузится: подпись карточки, скелетоны на месте чипа, цены и значений. */
export function loadingView(caption: string): SettingsSubscription {
  return {
    caption,
    rows: [
      { icon: 'calendar', label: SETTINGS_TEXTS.rows.accessUntil },
      { icon: 'clock', label: SETTINGS_TEXTS.rows.left },
    ],
    action: { label: SETTINGS_TEXTS.cancel, disabled: true },
  };
}
