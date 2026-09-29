// PaywallSheet (PLAN §6.2 «Шторка оплаты», §8.2, §8.3 п.1, §12.7) [решение 11]: шторка оплаты в
// Mini App. Открывается кнопкой «Оформить подписку» в SubscribeCard [9326] и по ответу 402.
// Своего скриншота у конкурента нет — шторка выведена из компонентов (§12.7):
// BottomSheet [9303, 9320] → цена как в SubscriptionCard [9305] → кнопки способов оплаты в стиле
// CTA [9326] → форма email (TextField, SearchField-стиль) и согласий (Checkbox) → NoteCard [9305].
// Все тексты — пропсами: их нет у конкурента (TEXTS.md «Тексты, которых нет у конкурента»),
// в историях — плейсхолдеры [уточнить]. Отступы между блоками — [уточнить] (скриншота нет).
//
// Поведение (§6.2):
// - «Оплата РФ картой»: если нужны email и согласия (`checkoutForm`), кнопка отправляет форму —
//   `onCheckoutSubmit` (→ `POST /v1/billing/checkout-data`, затем `openLink('/pay/checkout?t=…')`);
//   иначе сразу `onPay('card')`;
// - «Stars»: `onPay('stars')` (→ `POST /v1/billing/stars/invoice` → `invoice.openUrl`);
// - какие способы показывать — флаги §8.2 (`payments.yookassa.enabled_in_miniapp`,
//   `payments.stars.enabled`) приходят в ответе 402 / bootstrap, сюда — пропсом `methods`.
import { type FormEvent, type MouseEvent, type ReactNode, useId, useState } from 'react';
import { NoteCard } from '../cards/NoteCard.tsx';
import { Checkbox } from '../controls/Checkbox.tsx';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { TextField } from '../controls/TextField.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

export type PaymentMethod = 'card' | 'stars';

/** Флаги способов оплаты (§8.2). Выключенный способ не показывается. */
export interface PaymentMethods {
  /** ЮKassa в Mini App — `payments.yookassa.enabled_in_miniapp`. */
  card: boolean;
  /** Telegram Stars — `payments.stars.enabled`. */
  stars: boolean;
}

/**
 * Согласие: текст и ссылка на документ (оферта, политика ПД — `legal_documents`, §5.7). Подпись
 * целиком (`text` + `linkText` + `after`) — та, что видит человек у галочки: её sha256 пишется в
 * `consents` (§8.3 п. 1).
 */
export interface PaywallConsent {
  /** Текст до ссылки: «Принимаю условия» [уточнить]. */
  text: ReactNode;
  /** Текст ссылки: «публичной оферты» [уточнить]. */
  linkText: ReactNode;
  href: string;
  /** Текст после ссылки — продолжение подписи. */
  after?: ReactNode;
}

/** Ссылка на документ в тексте шторки: оферта в заметке об автопродлении [закон]. */
export interface PaywallLink {
  text: ReactNode;
  href: string;
}

/** Данные формы для чека (§8.3 п.1): обе галочки на момент отправки поставлены. */
export interface CheckoutData {
  email: string;
  offerAccepted: true;
  privacyAccepted: true;
}

/** Форма email и согласий — шаг перед оплатой картой, если данных для чека ещё нет (§6.2). */
export interface PaywallCheckoutForm {
  /** Доступное имя поля email [уточнить]. */
  emailLabel: string;
  /** Плейсхолдер поля email [уточнить]. */
  emailPlaceholder: string;
  /** Email, который уже известен (подставляется в поле). */
  defaultEmail?: string;
  /** Ошибка email от формы или API (неверный формат) [уточнить]. */
  emailError?: ReactNode;
  /** Акцепт оферты и согласие на автоплатёж — отдельное явное действие [закон]. */
  offer: PaywallConsent;
  /** Согласие на обработку ПД — отдельно от оферты (152-ФЗ ст. 9) [закон]. */
  privacy: PaywallConsent;
}

export interface PaywallSheetProps
  extends Omit<BottomSheetProps, 'children' | 'subtitle' | 'subtitleVariant' | 'title'> {
  /** Заголовок шторки: «Подписка {BRAND}» [уточнить]. */
  title: ReactNode;
  /** Цена: «499 ₽» (`price-lg`, как в SubscriptionCard). */
  price: ReactNode;
  /** Период: «/мес» (`per-period`). */
  period: ReactNode;
  /** Какие способы оплаты показывать (флаги §8.2). */
  methods: PaymentMethods;
  /** Подпись кнопки ЮKassa: «Оплата РФ картой» [уточнить]. */
  cardLabel: ReactNode;
  /** Подпись кнопки Stars: «299 ⭐» [уточнить]. */
  starsLabel: ReactNode;
  /** Форма email и согласий; не задана — данные для чека уже есть, форма не нужна. */
  checkoutForm?: PaywallCheckoutForm;
  /** Заметка об автопродлении (NoteCard) [уточнить текст]. */
  note?: ReactNode;
  /** Ссылка на оферту в конце заметки [закон, §6.2 «Шторка оплаты»]. */
  noteLink?: PaywallLink;
  /**
   * Идёт оплата этим способом (запрос к API): кнопка `disabled` + `aria-busy`, остальные кнопки и
   * форма недоступны, чтобы не создать второй платёж.
   */
  pending?: PaymentMethod;
  /** Оплата без формы: карта (данные для чека уже есть) или Stars. */
  onPay?: (method: PaymentMethod) => void;
  /** Отправка формы перед оплатой картой. */
  onCheckoutSubmit?: (data: CheckoutData) => void;
  /**
   * Открытие ссылки на документ. Задан — переход по ссылке отменяется и вызывается он (в Telegram —
   * `openLink`, §5.2); не задан — обычная ссылка в новой вкладке.
   */
  onOpenLink?: (href: string) => void;
}

export function PaywallSheet({
  title,
  price,
  period,
  methods,
  cardLabel,
  starsLabel,
  checkoutForm,
  note,
  noteLink,
  pending,
  onPay,
  onCheckoutSubmit,
  onOpenLink,
  ...props
}: PaywallSheetProps) {
  const formId = useId();
  const busy = pending !== undefined;
  const [email, setEmail] = useState(checkoutForm?.defaultEmail ?? '');
  const [offerAccepted, setOfferAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);
  // [уточнить] Пока обе галочки не поставлены, оплата картой через форму недоступна (кнопка
  // disabled) — согласия обязательны (§8.3 п.1); подсказки «поставьте галочку» нет.
  const consentsGiven = offerAccepted && privacyAccepted;
  const showCard = methods.card;
  const showForm = showCard && checkoutForm !== undefined;

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !offerAccepted || !privacyAccepted) return;
    onCheckoutSubmit?.({ email: email.trim(), offerAccepted: true, privacyAccepted: true });
  };

  const renderLink = (link: PaywallLink) => (
    <a
      href={link.href}
      target="_blank"
      rel="noreferrer"
      // [уточнить] Ссылка — `accent-text` (как текстовые ссылки-акценты §12.1) с подчёркиванием.
      className="text-accent-text underline"
      onClick={
        onOpenLink
          ? (event: MouseEvent<HTMLAnchorElement>) => {
              event.preventDefault();
              onOpenLink(link.href);
            }
          : undefined
      }
    >
      {link.text}
    </a>
  );

  const renderConsent = (consent: PaywallConsent) => (
    <>
      {consent.text} {renderLink({ text: consent.linkText, href: consent.href })}
      {consent.after}
    </>
  );

  return (
    <BottomSheet {...props} title={title} aria-busy={busy || undefined}>
      {/* Низ: 63,33 до края вьюпорта — как у шторки сортировки [9320], [уточнить]. */}
      <div className="flex min-w-0 flex-col pb-[63.33px]">
        {/*
         * Цена — как в SubscriptionCard [9305]: `price-lg` 30/900 `text-strong`, пробел до «₽» уже
         * на 2,33, «/мес» — `per-period` 14/800 `text-per-period` через 3 после «₽».
         */}
        <p className="type-price-lg text-text-strong trim-cap [word-spacing:-2.33px]">
          {price}
          <span className="ml-3 type-per-period text-text-per-period">{period}</span>
        </p>

        {/*
         * Кнопки способов оплаты — PrimaryButton `cta` [9326] на всю ширину, по одной в ряд (как
         * клавиатура B4, §7). Зазор 10 — как между строками контактов, [уточнить].
         */}
        {(showCard || methods.stars) && (
          <div className="mt-24 flex min-w-0 flex-col gap-10">
            {showCard && (
              <PrimaryButton
                variant="cta"
                className="w-full"
                data-method="card"
                type={showForm ? 'submit' : 'button'}
                form={showForm ? formId : undefined}
                disabled={busy || (showForm && !consentsGiven)}
                aria-busy={pending === 'card' || undefined}
                onClick={showForm ? undefined : () => onPay?.('card')}
              >
                {cardLabel}
              </PrimaryButton>
            )}
            {methods.stars && (
              <PrimaryButton
                variant="cta"
                className="w-full"
                data-method="stars"
                disabled={busy}
                aria-busy={pending === 'stars' || undefined}
                onClick={() => onPay?.('stars')}
              >
                {starsLabel}
              </PrimaryButton>
            )}
          </div>
        )}

        {showForm && (
          // Форма — отдельный блок под кнопками; кнопка карты отправляет её атрибутом `form`.
          // `noValidate`: проверку email делает приложение (ошибка — `emailError`), нативные
          // пузыри WebView не показываем.
          <form id={formId} noValidate onSubmit={submit} className="mt-24 flex min-w-0 flex-col">
            <TextField
              type="email"
              name="email"
              label={checkoutForm.emailLabel}
              placeholder={checkoutForm.emailPlaceholder}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              error={checkoutForm.emailError}
              disabled={busy}
              required
            />
            {/* Согласия — зазор 16 до поля и 12 между собой, [уточнить]. */}
            <div className="mt-16 flex min-w-0 flex-col gap-12">
              <Checkbox
                name="offer"
                checked={offerAccepted}
                onChange={(event) => setOfferAccepted(event.target.checked)}
                disabled={busy}
                required
              >
                {renderConsent(checkoutForm.offer)}
              </Checkbox>
              <Checkbox
                name="privacy"
                checked={privacyAccepted}
                onChange={(event) => setPrivacyAccepted(event.target.checked)}
                disabled={busy}
                required
              >
                {renderConsent(checkoutForm.privacy)}
              </Checkbox>
            </div>
          </form>
        )}

        {/* Заметка об автопродлении — NoteCard [9305]; ссылка на оферту — в конце [закон]. */}
        {note !== undefined && (
          <NoteCard className="mt-24">
            {note}
            {noteLink !== undefined && <> {renderLink(noteLink)}</>}
          </NoteCard>
        )}
      </div>
    </BottomSheet>
  );
}
