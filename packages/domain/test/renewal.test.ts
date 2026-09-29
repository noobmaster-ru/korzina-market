import { describe, expect, it } from 'vitest';
import {
  classifyDecline,
  DUNNING_OFFSETS_DAYS,
  RENEWAL_GRACE_MS,
  renewalFailure,
} from '../src/index.ts';

// Отказы автосписания и повторы (PLAN §8.3 «Автопродление», §19 п. 6).

const at = (iso: string) => new Date(iso);
const END = at('2026-10-29T12:00:00Z');

describe('classifyDecline', () => {
  it('жёсткие — без повторов; internal_timeout — сразу; остальное — по расписанию', () => {
    for (const reason of [
      'permission_revoked',
      'card_expired',
      'payment_method_restricted',
      'fraud_suspected',
      'country_forbidden',
      '3d_secure_failed',
    ]) {
      expect(classifyDecline(reason), reason).toBe('hard');
    }
    expect(classifyDecline('internal_timeout')).toBe('retry_now');
    for (const reason of [
      'insufficient_funds',
      'issuer_unavailable',
      'general_decline',
      'payment_method_limit_exceeded',
      'что-то новое',
      null,
      undefined,
    ]) {
      expect(classifyDecline(reason), String(reason)).toBe('soft');
    }
  });
});

describe('renewalFailure', () => {
  it('мягкий отказ: повторы D+1, D+3, D+5 от конца периода, доступ до исхода последней попытки; четвёртый — стоп', () => {
    expect(DUNNING_OFFSETS_DAYS).toEqual([1, 3, 5]);
    const graceUntil = new Date(at('2026-11-03T12:00:00Z').getTime() + RENEWAL_GRACE_MS);
    const now = at('2026-10-29T12:05:00Z');
    expect(
      renewalFailure({ periodEnd: END, failedAttempts: 1, reason: 'insufficient_funds', now }),
    ).toEqual({
      type: 'retry',
      nextChargeAt: at('2026-10-30T12:00:00Z'),
      graceUntil,
    });
    expect(
      renewalFailure({
        periodEnd: END,
        failedAttempts: 2,
        reason: 'general_decline',
        now: at('2026-10-30T12:05:00Z'),
      }),
    ).toMatchObject({ type: 'retry', nextChargeAt: at('2026-11-01T12:00:00Z'), graceUntil });
    expect(
      renewalFailure({
        periodEnd: END,
        failedAttempts: 3,
        reason: 'issuer_unavailable',
        now: at('2026-11-01T12:05:00Z'),
      }),
    ).toMatchObject({ type: 'retry', nextChargeAt: at('2026-11-03T12:00:00Z'), graceUntil });
    expect(
      renewalFailure({
        periodEnd: END,
        failedAttempts: 4,
        reason: 'insufficient_funds',
        now: at('2026-11-03T12:05:00Z'),
      }),
    ).toEqual({ type: 'stop', reason: 'exhausted' });
  });

  it('жёсткий — стоп сразу; internal_timeout — через 5 минут; лимит способа — не раньше следующего дня', () => {
    const now = at('2026-10-29T12:05:00Z');
    expect(
      renewalFailure({ periodEnd: END, failedAttempts: 1, reason: 'card_expired', now }),
    ).toEqual({
      type: 'stop',
      reason: 'hard',
    });
    expect(
      renewalFailure({ periodEnd: END, failedAttempts: 1, reason: 'internal_timeout', now }),
    ).toMatchObject({
      type: 'retry',
      nextChargeAt: at('2026-10-29T12:10:00Z'),
    });
    // Повтор по расписанию D+3 уже прошёл (worker стоял) — не раньше чем через 5 минут.
    const late = at('2026-11-02T00:00:00Z');
    expect(
      renewalFailure({
        periodEnd: END,
        failedAttempts: 2,
        reason: 'insufficient_funds',
        now: late,
      }),
    ).toMatchObject({
      nextChargeAt: at('2026-11-02T00:05:00Z'),
    });
    expect(
      renewalFailure({
        periodEnd: END,
        failedAttempts: 1,
        reason: 'payment_method_limit_exceeded',
        now: at('2026-10-29T23:00:00Z'),
      }),
    ).toMatchObject({ nextChargeAt: at('2026-10-30T23:00:00Z') });
  });
});
