import { type Database, loadAccessSources, type OutboxDispatchJob } from '@tema/db';
import { billingStatus, KOPECKS_PER_RUB } from '@tema/domain';
import type { InlineKeyboard } from '@tema/platform';
import {
  type BotBannerKey,
  type BotTextKey,
  type BotTextVars,
  checkoutFormKeyboard,
  mainKeyboard,
  paymentKeyboard,
  refreshLinkKeyboard,
  renderBotText,
  SUPPORT_FALLBACK,
} from '@tema/telegram';
import { type BotTextSource, loadCatalogCounts } from './texts.ts';

// Сообщения бота по видам (PLAN §7.2; этап 4.6): текст с правками админки, значения
// плейсхолдеров — из БД на момент отправки (статус, цена, числа каталога), клавиатура и слот
// баннера. Баннер прикладывает отправка (outbox.ts): он зависит от S3 и кэша file_id.

export interface RenderContext {
  readonly db: Database;
  readonly texts: BotTextSource;
  /** URL Mini App с `?v=<build>` (§5.2). */
  readonly miniAppUrl: string;
  /** Домен лендинга с офертой и политикой ПД (решение заказчика 29.09.2026). */
  readonly appDomain: string;
  readonly now: Date;
  /**
   * Счёт-подписка Stars для url-кнопки под B4 и B8 (§8.4 п. 1): ссылка или `undefined` — счёт
   * не создался, кнопка откроет шторку оплаты в Mini App.
   */
  readonly starsInvoiceLink?: (userId: string, plan: StarsPlan) => Promise<string | undefined>;
}

/** Тариф для счёта Stars: название (оно же подпись цены) и цена в звёздах. */
export interface StarsPlan {
  readonly title: string;
  readonly priceXtr: number;
}

/** Пользователь-получатель: что нужно текстам о доступе. */
export interface Recipient {
  readonly userId: string;
  readonly trialEndsAt: Date | null;
}

export interface RenderedMessage {
  readonly text: BotTextKey;
  readonly html: string;
  readonly keyboard?: InlineKeyboard;
  readonly banner?: BotBannerKey;
}

const pad = (value: number) => String(value).padStart(2, '0');

/** «26.10.2026 05:29» — дата в B2, в UTC [9291]. */
export function formatDateTimeUtc(date: Date): string {
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/** «29.10» — конец бесплатного месяца в B1 (§7.2: «триал до DD.MM»), в UTC, как B2. */
export function formatDayMonthUtc(date: Date): string {
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}`;
}

/** Сумма в рублях: «1 490», копейки — только если они есть («499,50»); разряды — NBSP. */
function formatRubles(amountKopecks: number): string {
  const rubles = Math.floor(amountKopecks / KOPECKS_PER_RUB);
  const kopecks = amountKopecks % KOPECKS_PER_RUB;
  const whole = String(rubles).replace(/\B(?=(\d{3})+(?!\d))/g, String.fromCharCode(0xa0));
  return kopecks === 0 ? whole : `${whole},${pad(kopecks)}`;
}

/** Цена тарифа: «499 ₽/мес», копейки — только если они есть («499,50 ₽/мес»). */
export function formatPlanPrice(priceKopecks: number, periodLabel: string): string {
  return `${formatRubles(priceKopecks)} ₽${periodLabel}`;
}

/** Сумма платежа в B5: «499 руб.» — как у конкурента «590.0 руб.» [9467], без «.0». */
export function formatPaymentAmount(amountKopecks: number): string {
  return `${formatRubles(amountKopecks)} руб.`;
}

async function supportVars(db: Database): Promise<Pick<BotTextVars, 'SUPPORT'>> {
  const settings = await db
    .selectFrom('app_settings')
    .select('support_username')
    .executeTakeFirstOrThrow();
  return {
    SUPPORT:
      settings.support_username === null ? SUPPORT_FALLBACK : `@${settings.support_username}`,
  };
}

function legalVars(appDomain: string): Pick<BotTextVars, 'OFFER_URL' | 'PRIVACY_URL'> {
  return {
    OFFER_URL: `https://${appDomain}/offer`,
    PRIVACY_URL: `https://${appDomain}/privacy`,
  };
}

/**
 * Цена тарифа и кнопки оплаты по флагам в боте (§8.2) — у B4 и B8 «автопродление отключено».
 * Stars — url-кнопкой со счётом на этого пользователя (§8.4 п. 1).
 */
async function paymentOffer(ctx: RenderContext, userId: string) {
  const [plan, settings] = await Promise.all([
    ctx.db
      .selectFrom('plans')
      .select(['title', 'price_rub', 'price_xtr', 'period_label'])
      .where('is_active', '=', true)
      .executeTakeFirstOrThrow(),
    ctx.db
      .selectFrom('app_settings')
      .select(['yookassa_enabled_in_bot', 'stars_enabled'])
      .executeTakeFirstOrThrow(),
  ]);
  const starsUrl = settings.stars_enabled
    ? await ctx.starsInvoiceLink?.(userId, { title: plan.title, priceXtr: plan.price_xtr })
    : undefined;
  const keyboard = paymentKeyboard(
    (key) => ctx.texts.text(key),
    ctx.miniAppUrl,
    { card: settings.yookassa_enabled_in_bot, stars: settings.stars_enabled },
    starsUrl,
  );
  return {
    price: formatPlanPrice(plan.price_rub, plan.period_label),
    ...(keyboard === undefined ? {} : { keyboard }),
  };
}

function render(
  ctx: RenderContext,
  text: BotTextKey,
  vars: BotTextVars,
  extra: Omit<RenderedMessage, 'text' | 'html'> = {},
): RenderedMessage {
  return { text, html: renderBotText(text, ctx.texts.text(text), vars), ...extra };
}

export async function renderOutboxMessage(
  ctx: RenderContext,
  job: OutboxDispatchJob,
  recipient: Recipient,
): Promise<RenderedMessage> {
  const main = mainKeyboard((key) => ctx.texts.text(key), ctx.miniAppUrl);
  switch (job.kind) {
    case 'b1': {
      if (recipient.trialEndsAt === null) throw new Error('B1 без начатого триала');
      return render(
        ctx,
        'b1',
        {
          TRIAL_END: formatDayMonthUtc(recipient.trialEndsAt),
          ...legalVars(ctx.appDomain),
          ...(await supportVars(ctx.db)),
        },
        { keyboard: main, banner: 'b1' },
      );
    }
    case 'b2': {
      // Статус считает та же функция, что экран «Настройки» (§7.2 «Техника»): триал и подписки.
      const sources = await loadAccessSources(ctx.db, recipient.userId);
      const status = billingStatus(
        { trialEndsAt: sources?.trialEndsAt ?? null, subscriptions: sources?.subscriptions ?? [] },
        ctx.now,
      );
      if (status.state === 'inactive' || status.until === null) {
        return render(ctx, 'b2.inactive', {}, { keyboard: main });
      }
      const days = String(status.daysLeft);
      if (status.state === 'trial') {
        return render(
          ctx,
          'b2.trial',
          { DAYS: days, DATE: formatDateTimeUtc(status.until) },
          { keyboard: main },
        );
      }
      // Оплачено: с автопродлением — дата следующего списания [9291], у `past_due` — следующей
      // попытки; без автопродления — конец доступа.
      if (status.autoRenew && status.nextChargeAt !== null) {
        return render(
          ctx,
          status.state === 'past_due' ? 'b2.past_due' : 'b2.paid',
          { DAYS: days, DATE: formatDateTimeUtc(status.nextChargeAt) },
          { keyboard: main },
        );
      }
      return render(
        ctx,
        'b2.paid_no_renew',
        { DAYS: days, DATE: formatDateTimeUtc(status.until) },
        { keyboard: main },
      );
    }
    case 'b3':
      return render(ctx, 'b3', {}, { keyboard: main, banner: 'b3' });
    case 'b4': {
      const [offer, counts] = await Promise.all([
        paymentOffer(ctx, recipient.userId),
        loadCatalogCounts(ctx.db),
      ]);
      return render(
        ctx,
        'b4',
        { PRICE: offer.price, ...counts },
        { ...(offer.keyboard === undefined ? {} : { keyboard: offer.keyboard }), banner: 'b4' },
      );
    }
    case 'b4a':
      // Данных для чека нет (§7.2, 54-ФЗ): форма — в шторке оплаты Mini App.
      return render(
        ctx,
        'b4a',
        {},
        { keyboard: checkoutFormKeyboard((key) => ctx.texts.text(key), ctx.miniAppUrl) },
      );
    case 'b5': {
      // Ссылка на оплату текстом [9467] и «🔁 Обновить ссылку» с этим платежом (§8.3 п. 3–4).
      // Сумма — этого платежа: с неё же пойдут продления (цена фиксируется, §19 п. 51).
      if (job.pay_url === undefined || job.payment_id === undefined) {
        throw new Error('b5 без ссылки или платежа');
      }
      const payment = await ctx.db
        .selectFrom('payments')
        .select('amount')
        .where('id', '=', job.payment_id)
        .executeTakeFirstOrThrow();
      return render(
        ctx,
        'b5',
        {
          PAY_URL: job.pay_url,
          AMOUNT: formatPaymentAmount(payment.amount),
          ...legalVars(ctx.appDomain),
        },
        { keyboard: refreshLinkKeyboard((key) => ctx.texts.text(key), job.payment_id) },
      );
    }
    case 'b6': {
      // Оплата прошла [9290]: ссылка в канал внутри, если человека нет в канале (её выдаёт
      // channel.invite), иначе — B6 без строк ссылки.
      const support = await supportVars(ctx.db);
      return job.invite_link === undefined
        ? render(ctx, 'b6.no_link', support, { keyboard: main, banner: 'b6' })
        : render(
            ctx,
            'b6',
            { INVITE_URL: job.invite_link, ...support },
            { keyboard: main, banner: 'b6' },
          );
    }
    case 'b8': {
      // Автосписание не прошло (§8.3): повтор — дата попытки; стоп — предложение оплатить заново.
      if (job.b8 === undefined) throw new Error('b8 без исхода');
      if (job.b8.outcome === 'retry') {
        return render(
          ctx,
          'b8.retry',
          { DATE: formatDateTimeUtc(new Date(job.b8.next_charge_at)) },
          { keyboard: main },
        );
      }
      const offer = await paymentOffer(ctx, recipient.userId);
      return render(
        ctx,
        'b8.stopped',
        { PRICE: offer.price },
        offer.keyboard === undefined ? {} : { keyboard: offer.keyboard },
      );
    }
    case 'stars_conflict':
      // Продление звёздами снова отключено: автопродление уже у другой подписки (§8.1).
      return render(ctx, 'stars.conflict', {}, { keyboard: main });
    case 'invite': {
      if (job.invite_link === undefined) throw new Error('invite без ссылки');
      return render(ctx, 'invite', { INVITE_URL: job.invite_link });
    }
    case 'support':
      // Ответ «Тех поддержки» — с клавиатурой 1+2, как у конкурента [9466].
      return render(ctx, 'support', await supportVars(ctx.db), { keyboard: main });
    case 'paysupport':
      return render(ctx, 'paysupport', await supportVars(ctx.db));
    case 'terms':
      return render(ctx, 'terms', legalVars(ctx.appDomain));
  }
}
