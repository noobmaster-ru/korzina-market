import { createHash } from 'node:crypto';
import {
  autorenewRoute,
  type BillingStatusDto,
  billingRoute,
  CHECKOUT_CONSENT_TEXTS,
  type CheckoutResponse,
  checkoutDataRoute,
  checkoutRoute,
  type StarsInvoiceResponse,
  starsInvoiceRoute,
} from '@tema/contracts';
import {
  CONSENT_DOCUMENTS,
  type ConsentType,
  checkoutDataReady,
  type Database,
  JOB_QUEUES,
  loadAccessSources,
  loadCurrentDocuments,
  markPaymentCreated,
} from '@tema/db';
import { billingStatus, hasRenewingSubscription, subscriptionLapsed } from '@tema/domain';
import { isYooKassaIp, parseNotification } from '@tema/yookassa';
import type { FastifyReply } from 'fastify';
import type { RouteModule } from '../app.ts';
import { requireUser } from '../auth.ts';
import { createRateLimitHook } from '../catalog/rate-limit.ts';
import { ApiError } from '../errors.ts';
import { loadPaywall } from '../paywall.ts';
import { type PayPage, payPageHtml } from './pages.ts';
import { signPayLink, verifyPayLink } from './pay-link.ts';
import { resumableSubscription, resumeAutorenew } from './resume-autorenew.ts';

// Оплата картой в Mini App (PLAN §6.2, §8.3; этап 5.2):
// - `POST /v1/billing/checkout-data` — email для чека и согласия (§8.3 п. 1, [закон]): email —
//   в `users.email`, каждое согласие — строкой `consents` (версия документа, sha256 подписи у
//   галочки, канал, хэш launch-данных сессии, IP, User-Agent). Одной транзакцией.
// - `POST /v1/billing/checkout` — ссылка редиректора для шторки (одноразовый токен, §8.3 п. 3).
// - `GET /pay/checkout?t=` — редиректор: строка `payments` (`creating`), POST в ЮKassa с её
//   ключом идемпотентности, 302 на форму оплаты. Повторный переход по той же ссылке — тот же
//   платёж (ключ — нонс токена).
// - `POST /api/webhooks/yookassa` — уведомление: IP allowlist, запись `webhook_events` и задача
//   `yookassa.process_event` одной транзакцией, ответ 200 сразу (§8.3 п. 6); источник истины —
//   GET платежа в worker.
// - `GET /v1/billing` — статус для «Настроек» (та же `billingStatus`, что B2, §7.2 «Техника»);
//   `POST /v1/billing/autorenew` — «Отменить подписку», отказ от автосписаний по 376-ФЗ
//   (этап 5.3): под блокировкой строки `users`, как автосписание, — отказ и списание не
//   разминутся. Stars (этап 5.4) — флаг у нас и задача `stars.cancel` в той же транзакции:
//   продление отменит Telegram (`editUserStarSubscription`).
// - `POST /v1/billing/stars/invoice` — счёт-подписка Stars для `invoice.openUrl` (§8.4 п. 1,
//   этап 5.4): флаг, подписка с автопродлением, `createInvoiceLink` через ретранслятор. Счёт
//   дёргает Bot API — лимит запросов по users.id, как у каталога (§6.4).

/** Какую подпись видел человек у каждого согласия: оферта и автоплатёж — одна галочка. */
const CONSENT_TEXT: Record<ConsentType, string> = {
  offer: CHECKOUT_CONSENT_TEXTS.offer_autopay,
  autopay: CHECKOUT_CONSENT_TEXTS.offer_autopay,
  pd_processing: CHECKOUT_CONSENT_TEXTS.pd_processing,
};

const sha256 = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

/** User-Agent — в журнал согласий, не длиннее разумного. */
const UA_MAX_LENGTH = 512;

async function cardEnabledInMiniApp(db: Database): Promise<boolean> {
  const settings = await db
    .selectFrom('app_settings')
    .select('yookassa_enabled_in_miniapp')
    .executeTakeFirstOrThrow();
  return settings.yookassa_enabled_in_miniapp;
}

async function activePlan(db: Database) {
  return db
    .selectFrom('plans')
    .select(['title', 'price_rub'])
    .where('is_active', '=', true)
    .executeTakeFirstOrThrow();
}

/** Статус подписки для «Настроек» (§6.2 `/v1/billing`). */
async function loadBilling(db: Database, userId: string, now: Date): Promise<BillingStatusDto> {
  const [sources, plan] = await Promise.all([
    loadAccessSources(db, userId),
    db
      .selectFrom('plans')
      .select(['title', 'period_label', 'price_rub', 'price_xtr', 'period_days', 'trial_days'])
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow(),
  ]);
  const status = billingStatus(
    { trialEndsAt: sources?.trialEndsAt ?? null, subscriptions: sources?.subscriptions ?? [] },
    now,
  );
  const card =
    status.subscription?.provider === 'yookassa'
      ? await db
          .selectFrom('subscriptions')
          .innerJoin('payment_methods', 'payment_methods.id', 'subscriptions.payment_method_id')
          .select(['payment_methods.card_last4', 'payment_methods.card_type'])
          .where('subscriptions.id', '=', status.subscription.id)
          .executeTakeFirst()
      : undefined;
  const resumable = await resumableSubscription(db, userId, now);
  const autopay =
    resumable === undefined ? undefined : (await loadCurrentDocuments(db)).get('autopay_terms');
  return {
    plan,
    status: status.state,
    access_until: status.until?.toISOString() ?? null,
    days_left: status.daysLeft,
    auto_renew: status.autoRenew,
    next_charge_at: status.nextChargeAt?.toISOString() ?? null,
    next_charge_amount: status.nextChargeAmount,
    provider: status.subscription?.provider ?? null,
    subscription_id: status.subscription?.id ?? null,
    can_enable_autorenew: resumable !== undefined && autopay !== undefined,
    renewal_terms:
      resumable === undefined || autopay === undefined
        ? null
        : {
            amount: resumable.price_amount,
            period_days: resumable.period_days,
            next_charge_at: resumable.current_period_end.toISOString(),
            document_id: autopay.id,
            revocation_id: resumable.revocation_id,
          },
    card: card === undefined ? null : { last4: card.card_last4, type: card.card_type },
  };
}

export const billingRoutes: RouteModule = (app, ctx) => {
  app.route({
    ...ctx.route(billingRoute),
    handler: async (request) => loadBilling(ctx.db, requireUser(request).id, ctx.now()),
  });

  app.route({
    ...ctx.route(autorenewRoute),
    handler: async (request) => {
      const user = requireUser(request);
      const now = ctx.now();
      const billing = ctx.billing;
      await ctx.db.transaction().execute(async (trx) => {
        const sources = await loadAccessSources(trx, user.id, { lock: true });
        if (request.body.enabled) {
          await resumeAutorenew(trx, {
            userId: user.id,
            subscriptionId: request.body.subscription_id,
            expectedTerms: request.body.expected_terms,
            now,
            launchDataHash: user.launchDataHash,
            ip: request.ip,
            ua: request.headers['user-agent']?.slice(0, UA_MAX_LENGTH) ?? null,
          });
          return;
        }
        const renewing = sources?.subscriptions.find(
          (subscription) => subscription.autoRenew && !subscriptionLapsed(subscription, now),
        );
        // Автопродления нет — отменять нечего: ответ — текущий статус (повторное нажатие).
        if (renewing === undefined) return;
        if (renewing.provider === 'stars') {
          // Способа оплаты у нас нет — подписку ведёт Telegram: флаг и отмена у него.
          await trx
            .updateTable('subscriptions')
            .set({ auto_renew: false })
            .where('id', '=', renewing.id)
            .execute();
          if (billing === null) throw new Error('autorenew: задачи оплаты не настроены');
          await billing.jobs.send(trx, JOB_QUEUES.starsCancel, { subscription_id: renewing.id });
          request.log.info(
            { subscriptionId: renewing.id },
            'автопродление Stars отключено пользователем',
          );
          return;
        }
        const subscription = await trx
          .updateTable('subscriptions')
          .set({ auto_renew: false, next_charge_at: null })
          .where('id', '=', renewing.id)
          .returning('payment_method_id')
          .executeTakeFirstOrThrow();
        // Удалить способ в ЮKassa нельзя — запрет живёт у нас (§8.3), с записью отказа.
        if (subscription.payment_method_id !== null) {
          await trx
            .updateTable('payment_methods')
            .set({ status: 'revoked_by_user', revoked_at: now })
            .where('id', '=', subscription.payment_method_id)
            .where('status', '=', 'active')
            .execute();
          await trx
            .insertInto('consent_revocations')
            .values({
              user_id: user.id,
              payment_method_id: subscription.payment_method_id,
              reason: 'user_request',
              channel: 'miniapp',
              ip: request.ip,
              ua: request.headers['user-agent']?.slice(0, UA_MAX_LENGTH) ?? null,
            })
            .execute();
        }
        request.log.info({ subscriptionId: renewing.id }, 'автопродление отключено пользователем');
      });
      return loadBilling(ctx.db, user.id, now);
    },
  });

  const starsLimit = createRateLimitHook({ db: ctx.db, valkey: ctx.valkey, now: ctx.now }, ['api']);
  const starsBase = ctx.route(starsInvoiceRoute);
  const [session, ...afterSession] = starsBase.onRequest;
  app.route({
    ...starsBase,
    onRequest: session === undefined ? [starsLimit] : [session, starsLimit, ...afterSession],
    // Старая ссылка/API не создают новые счета (PLAN §19 п. 60).
    handler: async (): Promise<StarsInvoiceResponse> => ({ status: 'unavailable' }),
  });

  app.route({
    ...ctx.route(checkoutDataRoute),
    handler: async (request) => {
      const user = requireUser(request);
      const documents = await loadCurrentDocuments(ctx.db);
      const consents = (Object.keys(CONSENT_DOCUMENTS) as ConsentType[]).map((type) => {
        const document = documents.get(CONSENT_DOCUMENTS[type]);
        // Черновики вставляет миграция: без действующей версии — ошибка конфигурации (500).
        if (document === undefined) {
          throw new Error(`Нет действующей версии документа ${CONSENT_DOCUMENTS[type]}`);
        }
        return {
          user_id: user.id,
          type,
          document_id: document.id,
          text_sha256: sha256(CONSENT_TEXT[type]),
          channel: 'miniapp' as const,
          launch_data_hash: user.launchDataHash,
          ip: request.ip,
          ua: request.headers['user-agent']?.slice(0, UA_MAX_LENGTH) ?? null,
        };
      });
      await ctx.db.transaction().execute(async (trx) => {
        await trx
          .updateTable('users')
          .set({ email: request.body.email })
          .where('id', '=', user.id)
          .execute();
        await trx.insertInto('consents').values(consents).execute();
      });
      return loadPaywall(ctx.db, user.id);
    },
  });

  app.route({
    ...ctx.route(checkoutRoute),
    handler: async (request): Promise<CheckoutResponse> => {
      const user = requireUser(request);
      const billing = ctx.billing;
      const now = ctx.now();
      if (billing?.yookassa == null || !(await cardEnabledInMiniApp(ctx.db))) {
        return { status: 'unavailable' };
      }
      const sources = await loadAccessSources(ctx.db, user.id);
      if (sources !== undefined && hasRenewingSubscription(sources.subscriptions, now)) {
        return { status: 'already_subscribed' };
      }
      if (!(await checkoutDataReady(ctx.db, user.id))) return { status: 'form_required' };
      const { token, expiresAt } = signPayLink(billing.payLinkKey, user.id, now);
      return {
        status: 'ready',
        url: `/pay/checkout?t=${token}`,
        expires_at: expiresAt.toISOString(),
      };
    },
  });

  app.get('/pay/checkout', async (request, reply: FastifyReply) => {
    const billing = ctx.billing;
    const backUrl = billing?.yookassa?.returnUrl ?? null;
    // Токен в адресе: не кэшировать и не отдавать в Referer форме оплаты.
    reply
      .header('cache-control', 'no-store')
      .header('referrer-policy', 'no-referrer')
      .type('text/html; charset=utf-8');
    const page = (status: number, name: PayPage) =>
      reply.code(status).send(payPageHtml(name, backUrl));

    const token = (request.query as { t?: unknown }).t;
    const link =
      billing !== null && typeof token === 'string'
        ? verifyPayLink(billing.payLinkKey, token, ctx.now())
        : null;
    if (billing === null || link === null) return page(410, 'expired');
    const yookassa = billing.yookassa;
    if (yookassa === null || !(await cardEnabledInMiniApp(ctx.db))) return page(503, 'unavailable');

    const idempotenceKey = `mini-${link.nonce}`;
    const findRow = () =>
      ctx.db
        .selectFrom('payments')
        .selectAll()
        .where('idempotence_key', '=', idempotenceKey)
        .executeTakeFirst();
    let row = await findRow();
    if (row === undefined) {
      const sources = await loadAccessSources(ctx.db, link.userId);
      if (sources === undefined) return page(410, 'expired');
      if (hasRenewingSubscription(sources.subscriptions, ctx.now())) {
        return page(200, 'already_subscribed');
      }
      if (!(await checkoutDataReady(ctx.db, link.userId))) return page(200, 'form_required');
      const plan = await activePlan(ctx.db);
      // Строка — до запроса к ЮKassa (§8.3 п. 2); гонка двух переходов — одна строка.
      await ctx.db
        .insertInto('payments')
        .values({
          user_id: link.userId,
          provider: 'yookassa',
          kind: 'initial',
          amount: plan.price_rub,
          currency: 'RUB',
          status: 'creating',
          idempotence_key: idempotenceKey,
          link_token: link.nonce,
        })
        .onConflict((oc) => oc.column('idempotence_key').doNothing())
        .execute();
      row = await findRow();
      if (row === undefined) throw new Error('/pay/checkout: строка платежа не записалась');
    }
    if (row.user_id !== link.userId) return page(410, 'expired');
    if (row.status === 'succeeded' || row.status === 'duplicate' || row.status === 'refunded') {
      return page(200, 'paid');
    }
    if (row.status === 'canceled') return page(410, 'expired');
    if (row.status === 'pending' && row.confirmation_url !== null) {
      return reply.redirect(row.confirmation_url, 302);
    }

    const [user, plan] = await Promise.all([
      ctx.db
        .selectFrom('users')
        .select('email')
        .where('id', '=', row.user_id)
        .executeTakeFirstOrThrow(),
      activePlan(ctx.db),
    ]);
    try {
      const created = await yookassa.provider.createPayment({
        amount: { amount: row.amount, currency: 'RUB' },
        idempotenceKey: row.idempotence_key ?? idempotenceKey,
        description: plan.title,
        metadata: { paymentRowId: row.id, subscriptionId: null, kind: 'initial', periodNo: 1 },
        savePaymentMethod: true,
        ...(user.email === null ? {} : { receiptEmail: user.email }),
        returnUrl: yookassa.returnUrl,
      });
      await markPaymentCreated(ctx.db, row.id, {
        providerPaymentId: created.payment.providerPaymentId,
        confirmationUrl: created.confirmationUrl,
        raw: created.payment.raw,
      });
      if (created.confirmationUrl === null || created.payment.status !== 'pending') {
        request.log.warn(
          { paymentId: row.id, status: created.payment.status },
          '/pay/checkout: платёж не ждёт оплаты — исход применит worker',
        );
        return page(200, created.payment.status === 'succeeded' ? 'paid' : 'failed');
      }
      return reply.redirect(created.confirmationUrl, 302);
    } catch (err) {
      // Строка остаётся `creating`: если платёж всё же создан, его найдёт сверка по metadata.
      request.log.error({ err, paymentId: row.id }, '/pay/checkout: ЮKassa не создала платёж');
      return page(503, 'failed');
    }
  });

  app.post('/api/webhooks/yookassa', async (request, reply) => {
    const billing = ctx.billing;
    if (billing === null) throw new ApiError('not_found', 'Оплата не настроена');
    const allowed = billing.webhookIpAllowed ?? isYooKassaIp;
    if (!allowed(request.ip)) {
      request.log.warn({ ip: request.ip }, 'вебхук ЮKassa: адрес не из списка ЮKassa');
      throw new ApiError('forbidden', 'Адрес не из списка ЮKassa');
    }
    const notification = parseNotification(request.body);
    if (notification === null) throw new ApiError('bad_request', 'Не уведомление ЮKassa');
    await ctx.db.transaction().execute(async (trx) => {
      const event = await trx
        .insertInto('webhook_events')
        .values({
          provider: 'yookassa',
          event: notification.event,
          object_id: notification.object.id,
          source_ip: request.ip,
          payload: JSON.stringify(notification),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await billing.jobs.send(trx, JOB_QUEUES.yookassaProcessEvent, { event_id: event.id });
    });
    // Ответ сразу: иначе ЮKassa повторяет доставку сутки (§8.3 п. 6).
    return reply.code(200).send({ ok: true });
  });
};
