import { randomUUID } from 'node:crypto';
import {
  type AdminPayment,
  type AdminRefund,
  type AdminUserBilling,
  adminPaymentRefundRoute,
  adminUserBillingRoute,
} from '@tema/contracts';
import { type Database, JOB_QUEUES } from '@tema/db';
import { writeAudit } from '../catalog/writer-support.ts';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { actorOf } from './guard.ts';
import { iso, isoOrNull } from './list.ts';

// Оплата пользователя в админке (PLAN §11; этап 5.2): подписки, платежи с возвратами, согласия —
// только чтение; «Вернуть платёж» — строка `refunds` (`admin`, автор), задача `billing.refund` и
// запись в аудит одной транзакцией. Отправит возврат и откатит период worker
// (apps/worker/src/billing/refunds.ts). Stars возвращаются только целиком (`refundStarPayment`,
// этап 5.4): частичного возврата у них нет.

/** `audit_log.entity` возврата. */
const PAYMENTS_AUDIT_ENTITY = 'payments';

const REFUNDABLE_STATUSES = new Set(['succeeded', 'duplicate']);

async function refundsOf(db: Database, paymentIds: readonly string[]) {
  if (paymentIds.length === 0) return [];
  return db
    .selectFrom('refunds')
    .leftJoin('admin_users', 'admin_users.id', 'refunds.admin_id')
    .select([
      'refunds.id',
      'refunds.payment_id',
      'refunds.amount',
      'refunds.status',
      'refunds.reason',
      'refunds.created_at',
      'admin_users.email as admin_email',
    ])
    .where('refunds.payment_id', 'in', [...paymentIds])
    .orderBy('refunds.created_at')
    .execute();
}

type RefundRow = Awaited<ReturnType<typeof refundsOf>>[number];

function refundDto(row: RefundRow): AdminRefund {
  return {
    id: row.id,
    amount: row.amount,
    status: row.status,
    reason: row.reason,
    admin_email: row.admin_email,
    created_at: iso(row.created_at),
  };
}

/** Остаток к возврату: сумма минус возвраты, кроме отменённых; Stars — только целиком. */
function refundable(
  payment: { readonly provider: string; readonly status: string; readonly amount: number },
  refunds: readonly RefundRow[],
): number {
  if (!REFUNDABLE_STATUSES.has(payment.status)) return 0;
  const taken = refunds
    .filter((refund) => refund.status !== 'canceled')
    .reduce((sum, refund) => sum + refund.amount, 0);
  if (payment.provider === 'stars') return taken === 0 ? payment.amount : 0;
  return Math.max(0, payment.amount - taken);
}

export const adminBillingRoutes: AdminRouteModule = (app, ctx) => {
  const { db } = ctx;

  app.route({
    ...ctx.route(adminUserBillingRoute),
    handler: async (request): Promise<AdminUserBilling> => {
      const userId = request.params.id;
      const user = await db
        .selectFrom('users')
        .select('id')
        .where('id', '=', userId)
        .executeTakeFirst();
      if (user === undefined) throw new ApiError('not_found', `Пользователь ${userId} не найден`);
      const [subscriptions, payments, consents] = await Promise.all([
        db
          .selectFrom('subscriptions as s')
          .leftJoin('payment_methods as m', 'm.id', 's.payment_method_id')
          .select([
            's.id',
            's.provider',
            's.status',
            's.auto_renew',
            's.current_period_start',
            's.current_period_end',
            's.next_charge_at',
            's.grace_until',
            's.expired_at',
            's.price_amount',
            's.price_currency',
            's.period_no',
            's.created_at',
            'm.card_first6',
            'm.card_last4',
            'm.card_type',
            'm.status as method_status',
          ])
          .where('s.user_id', '=', userId)
          .orderBy('s.created_at', 'desc')
          .execute(),
        db
          .selectFrom('payments')
          .select([
            'id',
            'provider',
            'provider_payment_id',
            'kind',
            'amount',
            'currency',
            'status',
            'subscription_id',
            'period_start',
            'period_end',
            'paid_at',
            'cancellation_reason',
            'created_at',
          ])
          .where('user_id', '=', userId)
          .orderBy('created_at', 'desc')
          .limit(200)
          .execute(),
        db
          .selectFrom('consents as c')
          .innerJoin('legal_documents as d', 'd.id', 'c.document_id')
          .select([
            'c.id',
            'c.type',
            'c.channel',
            'c.created_at',
            'd.type as document_type',
            'd.version as document_version',
            'd.title as document_title',
          ])
          .where('c.user_id', '=', userId)
          .orderBy('c.created_at', 'desc')
          .limit(200)
          .execute(),
      ]);
      const refunds = await refundsOf(
        db,
        payments.map((payment) => payment.id),
      );
      return {
        subscriptions: subscriptions.map((row) => ({
          id: row.id,
          provider: row.provider,
          status: row.status,
          auto_renew: row.auto_renew,
          current_period_start: iso(row.current_period_start),
          current_period_end: iso(row.current_period_end),
          next_charge_at: isoOrNull(row.next_charge_at),
          grace_until: isoOrNull(row.grace_until),
          expired_at: isoOrNull(row.expired_at),
          price_amount: row.price_amount,
          price_currency: row.price_currency,
          period_no: row.period_no,
          card:
            row.method_status === null
              ? null
              : {
                  first6: row.card_first6,
                  last4: row.card_last4,
                  type: row.card_type,
                  status: row.method_status,
                },
          created_at: iso(row.created_at),
        })),
        payments: payments.map((row): AdminPayment => {
          const own = refunds.filter((refund) => refund.payment_id === row.id);
          return {
            id: row.id,
            provider: row.provider,
            provider_payment_id: row.provider_payment_id,
            kind: row.kind,
            amount: row.amount,
            currency: row.currency,
            status: row.status,
            subscription_id: row.subscription_id,
            period_start: isoOrNull(row.period_start),
            period_end: isoOrNull(row.period_end),
            paid_at: isoOrNull(row.paid_at),
            cancellation_reason: row.cancellation_reason,
            created_at: iso(row.created_at),
            refunds: own.map(refundDto),
            refundable: refundable(row, own),
          };
        }),
        consents: consents.map((row) => ({
          id: row.id,
          type: row.type,
          document: {
            type: row.document_type,
            version: row.document_version,
            title: row.document_title,
          },
          channel: row.channel,
          created_at: iso(row.created_at),
        })),
      };
    },
  });

  app.route({
    ...ctx.route(adminPaymentRefundRoute),
    handler: async (request, reply) => {
      const paymentId = request.params.id;
      const actor = actorOf(request);
      const refund = await db.transaction().execute(async (trx) => {
        const payment = await trx
          .selectFrom('payments')
          .select(['id', 'provider', 'status', 'amount'])
          .where('id', '=', paymentId)
          .forUpdate()
          .executeTakeFirst();
        if (payment === undefined) throw new ApiError('not_found', `Платёж ${paymentId} не найден`);
        const available = refundable(payment, await refundsOf(trx, [payment.id]));
        if (available === 0) {
          throw new ApiError(
            'conflict',
            'Этот платёж нельзя вернуть: не оплачен или уже возвращён',
          );
        }
        const amount = request.body.amount ?? available;
        if (amount > available) {
          throw new ApiError('conflict', `Можно вернуть не больше ${available}`);
        }
        if (payment.provider === 'stars' && amount !== available) {
          throw new ApiError('conflict', 'Звёзды возвращаются только целиком');
        }
        const row = await trx
          .insertInto('refunds')
          .values({
            payment_id: payment.id,
            amount,
            reason: 'admin',
            admin_id: actor.adminId,
            idempotence_key: `refund-admin-${randomUUID()}`,
          })
          .returning(['id', 'amount', 'status', 'reason', 'created_at'])
          .executeTakeFirstOrThrow();
        const job = await ctx.jobs.send(trx, JOB_QUEUES.billingRefund, { refund_id: row.id });
        if (job === null) throw new Error('pg-boss не поставил задачу billing.refund');
        await writeAudit(trx, actor, {
          action: 'refund',
          entity: PAYMENTS_AUDIT_ENTITY,
          entityId: payment.id,
          diff: { amount, refund_id: row.id },
        });
        return row;
      });
      const admin = await db
        .selectFrom('admin_users')
        .select('email')
        .where('id', '=', actor.adminId ?? '')
        .executeTakeFirst();
      return reply.code(202).send({
        refund: {
          id: refund.id,
          amount: refund.amount,
          status: refund.status,
          reason: refund.reason,
          admin_email: admin?.email ?? null,
          created_at: iso(refund.created_at),
        },
      });
    },
  });
};
