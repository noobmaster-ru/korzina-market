import { createHash } from 'node:crypto';
import { AUTORENEW_CONSENT_TEXT, type AutorenewTerms } from '@tema/contracts';
import { type Database, loadAccessSources, loadCurrentDocuments } from '@tema/db';
import { billingStatus } from '@tema/domain';
import { ApiError } from '../errors.ts';

// PLAN §19 п. 65: явное новое согласие возвращает автопродление сохранённой карты.
// Платежей здесь нет; первый следующий платёж — в конце уже оплаченного периода.
export async function resumableSubscription(db: Database, userId: string, now: Date) {
  const sources = await loadAccessSources(db, userId);
  const main = billingStatus(
    { trialEndsAt: sources?.trialEndsAt ?? null, subscriptions: sources?.subscriptions ?? [] },
    now,
  ).subscription;
  if (main === null || main.autoRenew || main.provider !== 'yookassa') return undefined;
  const row = await db
    .selectFrom('subscriptions as s')
    .innerJoin('payment_methods as m', 'm.id', 's.payment_method_id')
    .select([
      's.id',
      's.current_period_end',
      's.payment_method_id',
      'm.expiry_month',
      'm.expiry_year',
      's.price_amount',
      's.period_days',
    ])
    .select((eb) =>
      eb
        .selectFrom('consent_revocations')
        .select('id')
        .whereRef('payment_method_id', '=', 'm.id')
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .limit(1)
        .as('revocation_id'),
    )
    .where('s.id', '=', main.id)
    .where('s.user_id', '=', userId)
    .where('s.status', '=', 'active')
    .where('s.current_period_end', '>', now)
    .where('m.user_id', '=', userId)
    .where('m.type', '=', 'bank_card')
    .where('m.status', 'in', ['active', 'revoked_by_user'])
    .executeTakeFirst();
  if (row === undefined || row.payment_method_id === null) return undefined;
  // Карта должна быть действительна на дату запланированного списания.
  if (
    row.expiry_year !== null &&
    row.expiry_month !== null &&
    row.expiry_year * 12 + row.expiry_month <
      row.current_period_end.getUTCFullYear() * 12 + row.current_period_end.getUTCMonth() + 1
  )
    return undefined;
  return row;
}

export async function resumeAutorenew(
  db: Database,
  input: {
    userId: string;
    subscriptionId: string;
    expectedTerms: AutorenewTerms;
    now: Date;
    launchDataHash: string | null;
    ip: string;
    ua: string | null;
  },
) {
  // Вызывается под той же блокировкой users, что выключение и worker списаний.
  const current = await db
    .selectFrom('subscriptions')
    .select(['auto_renew', 'status'])
    .where('id', '=', input.subscriptionId)
    .where('user_id', '=', input.userId)
    .executeTakeFirst();
  if (current?.auto_renew && current.status !== 'expired') return;
  const target = await resumableSubscription(db, input.userId, input.now);
  if (target === undefined || target.id !== input.subscriptionId) {
    throw new ApiError('conflict', 'Автопродление этой подписки нельзя возобновить');
  }
  const document = (await loadCurrentDocuments(db)).get('autopay_terms');
  if (document === undefined) throw new Error('Нет действующих условий автоплатежей');
  const terms = input.expectedTerms;
  if (
    terms.amount !== target.price_amount ||
    terms.period_days !== target.period_days ||
    terms.next_charge_at !== target.current_period_end.toISOString() ||
    terms.document_id !== document.id ||
    terms.revocation_id !== target.revocation_id
  ) {
    throw new ApiError('conflict', 'Условия изменились. Откройте подтверждение заново');
  }
  const consent = await db
    .insertInto('consents')
    .values({
      user_id: input.userId,
      type: 'autopay',
      document_id: document.id,
      text_sha256: createHash('sha256').update(AUTORENEW_CONSENT_TEXT).digest('hex'),
      channel: 'miniapp',
      launch_data_hash: input.launchDataHash,
      ip: input.ip,
      ua: input.ua,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .updateTable('payment_methods')
    .set({
      status: 'active',
      revoked_at: null,
      consent_id: consent.id,
    })
    .where('id', '=', target.payment_method_id)
    .where('user_id', '=', input.userId)
    .execute();
  await db
    .updateTable('subscriptions')
    .set({
      auto_renew: true,
      next_charge_at: target.current_period_end,
    })
    .where('id', '=', target.id)
    .execute();
}
