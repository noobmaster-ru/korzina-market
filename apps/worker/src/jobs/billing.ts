import { JOB_QUEUES } from '@tema/db';
import type { PaymentProvider, PaymentProviderId } from '@tema/platform';
import { starsProvider } from '@tema/telegram/bot-api';
import { createYooKassaClient, yookassaProvider } from '@tema/yookassa';
import type { PgBoss, Queue } from 'pg-boss';
import { type RefundContext, type RefundJobOutcome, runRefund } from '../billing/refunds.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `billing.refund` (PLAN §8.3 п. 9, §8.4 п. 5, §10): возврат провайдеру платежа — ЮKassa (если
 * заданы ключи магазина) или Stars (если есть Bot API). Очередь создаётся всегда: строку
 * возврата и задачу ставят оплата (дубль) и админка. Нет ни одного провайдера — задачи ждут.
 */

export const BILLING_REFUND_QUEUE_OPTIONS = {
  // Повторы — сбой провайдера или провайдер ещё не настроен; ключ идемпотентности тот же.
  retryLimit: 20,
  retryDelay: 30,
  retryBackoff: true,
  retryDelayMax: 3600,
  expireInSeconds: 120,
  notify: true,
} as const satisfies Omit<Queue, 'name'>;

export interface BillingRegistrationOptions {
  /** Для тестов: подменные провайдеры и часы. */
  readonly providers?: Partial<Record<PaymentProviderId, PaymentProvider>>;
  readonly now?: () => Date;
}

export async function registerBillingRefund(
  boss: PgBoss,
  deps: JobDeps,
  options: BillingRegistrationOptions = {},
): Promise<void> {
  await boss.createQueue(JOB_QUEUES.billingRefund, BILLING_REFUND_QUEUE_OPTIONS);
  await boss.updateQueue(JOB_QUEUES.billingRefund, BILLING_REFUND_QUEUE_OPTIONS);
  for (const target of [
    JOB_QUEUES.outboxDispatch,
    JOB_QUEUES.channelInvite,
    JOB_QUEUES.channelKick,
  ]) {
    await boss.createQueue(target);
  }
  const logger = deps.logger.child({ component: 'billing' });
  const yookassa = deps.config.yookassa;
  const api = deps.telegram?.api;
  const providers = options.providers ?? {
    ...(yookassa === undefined
      ? {}
      : {
          yookassa: yookassaProvider({
            client: createYooKassaClient(yookassa),
            receipt: yookassa.receipt,
          }),
        }),
    ...(api === undefined ? {} : { stars: starsProvider(api) }),
  };
  if (Object.keys(providers).length === 0) {
    logger.warn('billing.refund: нет ни ЮKassa, ни Bot API — возвраты ждут в очереди');
    return;
  }
  const ctx: RefundContext = {
    db: deps.db,
    boss,
    logger,
    now: options.now ?? (() => new Date()),
    providers,
  };
  await boss.work<object, RefundJobOutcome | null>(JOB_QUEUES.billingRefund, async ([job]) =>
    job === undefined ? null : runRefund(ctx, job.data),
  );
}
