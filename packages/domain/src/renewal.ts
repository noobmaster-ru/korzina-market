// Автопродление (PLAN §8.3 «Автопродление», §19 п. 6): что делать, если автосписание не прошло.
// Чистые правила; запись и сообщения — applyPayment (apps/worker).
import { RENEWAL_GRACE_MS } from './access.ts';
import { addDays } from './subscription.ts';

/**
 * Повторы после мягкого отказа — через 1, 3 и 5 суток от конца периода (§8.3, §19 п. 6).
 * Всего попыток — четыре: в конце периода и три повтора.
 */
export const DUNNING_OFFSETS_DAYS = [1, 3, 5] as const;

/** `internal_timeout` — повтор сразу, с новым ключом (§8.3): через столько. */
export const RETRY_NOW_DELAY_MS = 5 * 60_000;

/**
 * Жёсткие отказы (§8.3): повторять бессмысленно — способ оплаты `invalid`, автопродление
 * выключено. Причины ЮKassa (`cancellation_details.reason`).
 */
export const HARD_DECLINE_REASONS: ReadonlySet<string> = new Set([
  'permission_revoked',
  'card_expired',
  'payment_method_restricted',
  'fraud_suspected',
  'country_forbidden',
  '3d_secure_failed',
  'invalid_card_number',
  'invalid_csc',
  'call_issuer',
  'identification_required',
]);

export type DeclineKind = 'hard' | 'soft' | 'retry_now';

/**
 * Вид отказа: жёсткий — из списка выше, `internal_timeout` — повторить сразу, остальное
 * (`insufficient_funds`, `issuer_unavailable`, `general_decline`, `payment_method_limit_exceeded`
 * и незнакомые причины) — мягкий, по расписанию.
 */
export function classifyDecline(reason: string | null | undefined): DeclineKind {
  if (reason === 'internal_timeout') return 'retry_now';
  if (reason != null && HARD_DECLINE_REASONS.has(reason)) return 'hard';
  return 'soft';
}

export type RenewalFailureDecision =
  | {
      readonly type: 'retry';
      readonly nextChargeAt: Date;
      /** Доступ до исхода последней попытки (§19 п. 6): её время плюс запас на продление. */
      readonly graceUntil: Date;
    }
  | { readonly type: 'stop'; readonly reason: 'hard' | 'exhausted' };

export interface RenewalFailureInput {
  /** Конец оплаченного периода — от него считаются D+1/3/5. */
  readonly periodEnd: Date;
  /** Сколько попыток не прошло, вместе с этой (1 — первая, в конце периода). */
  readonly failedAttempts: number;
  readonly reason: string | null | undefined;
  readonly now: Date;
}

/** Что делать после неудачного автосписания (§8.3 «Жёсткие / мягкие отказы»). */
export function renewalFailure(input: RenewalFailureInput): RenewalFailureDecision {
  const kind = classifyDecline(input.reason);
  if (kind === 'hard') return { type: 'stop', reason: 'hard' };
  if (input.failedAttempts > DUNNING_OFFSETS_DAYS.length)
    return { type: 'stop', reason: 'exhausted' };
  const last = addDays(input.periodEnd, DUNNING_OFFSETS_DAYS[DUNNING_OFFSETS_DAYS.length - 1] ?? 0);
  const graceUntil = new Date(Math.max(last.getTime(), input.now.getTime()) + RENEWAL_GRACE_MS);
  if (kind === 'retry_now') {
    return {
      type: 'retry',
      nextChargeAt: new Date(input.now.getTime() + RETRY_NOW_DELAY_MS),
      graceUntil,
    };
  }
  const scheduled = addDays(input.periodEnd, DUNNING_OFFSETS_DAYS[input.failedAttempts - 1] ?? 0);
  // Лимит способа оплаты — не раньше следующего дня (§8.3).
  const notBefore =
    input.reason === 'payment_method_limit_exceeded'
      ? addDays(input.now, 1)
      : new Date(input.now.getTime() + RETRY_NOW_DELAY_MS);
  const nextChargeAt = new Date(Math.max(scheduled.getTime(), notBefore.getTime()));
  return {
    type: 'retry',
    nextChargeAt,
    graceUntil: new Date(Math.max(graceUntil.getTime(), nextChargeAt.getTime() + RENEWAL_GRACE_MS)),
  };
}
