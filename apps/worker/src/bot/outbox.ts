import { type Database, NOTIFICATION_KINDS, OUTBOX_KINDS, type OutboxDispatchJob } from '@tema/db';
import type { ExternalId, MediaSource, OutgoingMessage, SendResult } from '@tema/platform';
import type { S3Client } from '@tema/storage/s3';
import type { BotBannerKey, SendLimiter } from '@tema/telegram';
import {
  createStarsInvoiceLink,
  editTelegramMessage,
  STARS_INVOICE_DESCRIPTION,
  sendTelegramMessage,
} from '@tema/telegram/bot-api';
import type { Api } from 'grammy';
import { z } from 'zod';
import type { Logger } from '../logger.ts';
import { renderOutboxMessage, type StarsPlan } from './render.ts';
import { loadBotTexts } from './texts.ts';

// outbox.dispatch (PLAN §7.2, §7.3, §10; этап 4.6): все сообщения бота отправляет worker
// (решение заказчика 29.09.2026) — ответы на апдейты, B1, B3, B4, B6, ссылка в канал.
//
// - Уведомления с учётом (`notifications_sent`): перед отправкой проверяем, что строку ещё не
//   отметили, после — `sent_at` или `failure`. Повтор задачи (worker упал после отправки, но до
//   отметки) может дать дубль — вероятность мала, зато сообщение не теряется. Уведомления,
//   которые сообщение закрывает попутно (`covers`: ссылка внутри B6), отмечаются вместе с ним.
// - Бот заблокирован (403) — `user_identities.bot_blocked_at`, уведомление не шлём и не повторяем;
//   ответы на апдейты шлём всё равно: раз пользователь пишет боту, он его разблокировал.
// - Баннер — по `file_id` Telegram, если он получен для текущей картинки; иначе загружаем из S3
//   и запоминаем `file_id` из ответа. Без S3 (dev) — сообщение без фото.
// - Лимитер (§7.3) — общий с другими процессами: ответы не ждут, отложенные уступают
//   транзакционным. Ждать дольше `maxWaitMs` — исключение, задачу повторит pg-boss.
// - Кнопка Stars под B4 и B8 — счёт-подписка на получателя (§8.4 п. 1), создаётся при отправке;
//   Bot API не ответил — кнопка откроет шторку оплаты в Mini App, сообщение не задерживаем.
// - B5 по «🔁 Обновить ссылку» (`edit_message_id`) — правка того же сообщения (решение заказчика
//   30.09.2026): свои сообщения бот правит без срока. Сообщения нет (удалено) — новое.

const notificationSchema = z.object({ kind: z.enum(NOTIFICATION_KINDS), ref: z.string().min(1) });

const jobSchema = z.object({
  user_id: z.uuid(),
  kind: z.enum(OUTBOX_KINDS),
  priority: z.enum(['reply', 'transactional', 'background']),
  notification: notificationSchema.optional(),
  covers: z.array(notificationSchema).optional(),
  invite_link: z.url().optional(),
  pay_url: z.url().optional(),
  payment_id: z.uuid().optional(),
  edit_message_id: z.string().regex(/^\d+$/).optional(),
  b8: z
    .discriminatedUnion('outcome', [
      z.object({ outcome: z.literal('retry'), next_charge_at: z.iso.datetime({ offset: true }) }),
      z.object({ outcome: z.literal('stopped') }),
    ])
    .optional(),
});

export interface OutboxContext {
  readonly db: Database;
  readonly logger: Logger;
  readonly api: Api;
  readonly limiter: SendLimiter;
  /** Баннеры из S3; `undefined` — S3 не настроен, сообщения уходят без фото. */
  readonly s3: Pick<S3Client, 'getObject'> | undefined;
  readonly miniAppUrl: string;
  readonly appDomain: string;
  readonly now: () => Date;
}

export interface OutboxAttempt {
  /** Попытка последняя: временная ошибка станет окончательной. */
  readonly lastAttempt: boolean;
  readonly signal?: AbortSignal;
}

export type OutboxOutcome =
  | { readonly status: 'sent'; readonly messageId: string }
  | {
      readonly status: 'skipped';
      readonly reason: 'already_handled' | 'no_user' | 'no_identity' | 'blocked' | 'unavailable';
    }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

/** Лимитер не дал отправить за `maxWaitMs`: задачу повторит pg-boss. */
export class SendLimitBusyError extends Error {
  override readonly name = 'SendLimitBusyError';
}

/** Telegram просит подождать дольше, чем ждёт auto-retry: задачу повторит pg-boss. */
export class RateLimitedError extends Error {
  override readonly name = 'RateLimitedError';
}

async function markNotification(
  db: Database,
  job: OutboxDispatchJob,
  outcome: { readonly sentAt: Date } | { readonly failure: string },
): Promise<void> {
  if (job.notification === undefined) return;
  const marked = [job.notification, ...(job.covers ?? [])];
  await db
    .updateTable('notifications_sent')
    .set(
      'sentAt' in outcome
        ? { sent_at: outcome.sentAt }
        : { failure: outcome.failure.slice(0, 500) },
    )
    .where('user_id', '=', job.user_id)
    .where((eb) =>
      eb.or(marked.map(({ kind, ref }) => eb.and([eb('kind', '=', kind), eb('ref', '=', ref)]))),
    )
    .where('sent_at', 'is', null)
    .where('failure', 'is', null)
    .execute();
}

/** Уведомление уже отправлено или отказано — повтор задачи не шлёт его снова. */
async function alreadyHandled(db: Database, job: OutboxDispatchJob): Promise<boolean> {
  if (job.notification === undefined) return false;
  const row = await db
    .selectFrom('notifications_sent')
    .select(['sent_at', 'failure'])
    .where('user_id', '=', job.user_id)
    .where('kind', '=', job.notification.kind)
    .where('ref', '=', job.notification.ref)
    .executeTakeFirst();
  return row === undefined || row.sent_at !== null || row.failure !== null;
}

/** Фото в Bot API — до 10 МБ; обработанный баннер (≤ 2048 px, JPEG или PNG) заметно меньше. */
const TELEGRAM_PHOTO_MAX_BYTES = 10 * 1024 * 1024;

interface Banner {
  readonly key: BotBannerKey;
  readonly s3Key: string;
  readonly media: MediaSource;
}

/** Баннер сообщения: по `file_id`, если он получен для текущей картинки, иначе байтами из S3. */
async function loadBanner(ctx: OutboxContext, key: BotBannerKey): Promise<Banner | undefined> {
  const row = await ctx.db
    .selectFrom('bot_assets')
    .select(['s3_key', 'telegram_file_id', 'telegram_file_key'])
    .where('key', '=', key)
    .executeTakeFirst();
  if (row?.s3_key == null) return undefined;
  if (row.telegram_file_id !== null && row.telegram_file_key === row.s3_key) {
    return { key, s3Key: row.s3_key, media: { kind: 'platform_file', id: row.telegram_file_id } };
  }
  if (ctx.s3 === undefined) {
    ctx.logger.warn({ banner: key }, 'outbox: S3 не настроен — баннер не отправить, шлём текстом');
    return undefined;
  }
  const object = await ctx.s3.getObject(row.s3_key, { maxBytes: TELEGRAM_PHOTO_MAX_BYTES });
  const filename = row.s3_key.slice(row.s3_key.lastIndexOf('/') + 1);
  return { key, s3Key: row.s3_key, media: { kind: 'bytes', data: object.body, filename } };
}

/** `file_id` загруженного баннера — только если картинку не заменили, пока шла отправка. */
async function rememberFileId(db: Database, banner: Banner, fileId: string): Promise<void> {
  await db
    .updateTable('bot_assets')
    .set({ telegram_file_id: fileId, telegram_file_key: banner.s3Key })
    .where('key', '=', banner.key)
    .where('s3_key', '=', banner.s3Key)
    .execute();
}

/** Счёт Stars для кнопки под B4 и B8; сбой Bot API — `undefined`: кнопка откроет шторку. */
async function starsInvoiceLink(
  ctx: OutboxContext,
  userId: string,
  plan: StarsPlan,
): Promise<string | undefined> {
  try {
    const invoice = await createStarsInvoiceLink(ctx.api, userId, {
      title: plan.title,
      description: STARS_INVOICE_DESCRIPTION,
      label: plan.title,
      priceXtr: plan.priceXtr,
    });
    return invoice.url;
  } catch (err) {
    ctx.logger.warn({ err, userId }, 'outbox: счёт Stars не создан — кнопка откроет шторку');
    return undefined;
  }
}

/**
 * Отправка или, с `editMessageId`, правка прежнего сообщения (B5 по «🔁 Обновить ссылку»).
 * Править нечего (сообщение удалено, id чужой) — шлём новое; остальные исходы — как у отправки.
 */
async function deliver(
  ctx: OutboxContext,
  chatId: ExternalId,
  message: OutgoingMessage,
  editMessageId: string | undefined,
  log: Logger,
): Promise<SendResult & { readonly edited?: boolean }> {
  if (editMessageId !== undefined && message.photo === undefined) {
    const edited = await editTelegramMessage(ctx.api, chatId, editMessageId, message);
    if (edited.ok) return { ok: true, messageId: editMessageId, photoFileId: null, edited: true };
    if (edited.reason !== 'not_editable') return edited;
    log.info(
      { description: edited.description, messageId: editMessageId },
      'outbox: прежнее сообщение не изменить — отправляем новое',
    );
  }
  return sendTelegramMessage(ctx.api, chatId, message);
}

export async function runOutboxDispatch(
  ctx: OutboxContext,
  data: unknown,
  attempt: OutboxAttempt,
): Promise<OutboxOutcome> {
  const parsed = jobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'outbox: неверные данные задачи');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const job = parsed.data as OutboxDispatchJob;
  const log = ctx.logger.child({ kind: job.kind, userId: job.user_id });
  if (await alreadyHandled(ctx.db, job)) return { status: 'skipped', reason: 'already_handled' };

  const recipient = await ctx.db
    .selectFrom('users')
    .leftJoin('user_identities as i', (join) =>
      join.onRef('i.user_id', '=', 'users.id').on('i.platform', '=', 'telegram'),
    )
    .select([
      'users.id',
      'users.trial_ends_at',
      'i.id as identity_id',
      'i.external_id',
      'i.bot_blocked_at',
    ])
    .where('users.id', '=', job.user_id)
    .executeTakeFirst();
  if (recipient === undefined) return { status: 'skipped', reason: 'no_user' };
  if (recipient.identity_id === null || recipient.external_id === null) {
    await markNotification(ctx.db, job, { failure: 'no_identity' });
    return { status: 'skipped', reason: 'no_identity' };
  }
  if (recipient.bot_blocked_at !== null && job.priority !== 'reply') {
    await markNotification(ctx.db, job, { failure: 'blocked' });
    return { status: 'skipped', reason: 'blocked' };
  }

  try {
    const texts = await loadBotTexts(ctx.db);
    const rendered = await renderOutboxMessage(
      {
        db: ctx.db,
        texts,
        miniAppUrl: ctx.miniAppUrl,
        appDomain: ctx.appDomain,
        now: ctx.now(),
        starsInvoiceLink: (userId, plan) => starsInvoiceLink(ctx, userId, plan),
      },
      job,
      { userId: recipient.id, trialEndsAt: recipient.trial_ends_at },
    );
    const banner =
      rendered.banner === undefined ? undefined : await loadBanner(ctx, rendered.banner);
    const message: OutgoingMessage = {
      html: rendered.html,
      ...(rendered.keyboard === undefined ? {} : { keyboard: rendered.keyboard }),
      ...(banner === undefined ? {} : { photo: banner.media }),
    };

    const chatId = recipient.external_id;
    if (!(await ctx.limiter.acquire(chatId, job.priority, attempt.signal))) {
      throw new SendLimitBusyError('лимит отправки: очередь дольше ожидания, повтор позже');
    }
    const result = await deliver(ctx, chatId, message, job.edit_message_id, log);
    if (!result.ok) {
      switch (result.reason) {
        case 'blocked':
          await ctx.db
            .updateTable('user_identities')
            .set({ bot_blocked_at: ctx.now() })
            .where('id', '=', recipient.identity_id)
            .where('bot_blocked_at', 'is', null)
            .execute();
          await markNotification(ctx.db, job, { failure: 'blocked' });
          log.info('outbox: бот заблокирован пользователем — сообщение не отправлено');
          return { status: 'skipped', reason: 'blocked' };
        case 'unavailable':
          await markNotification(ctx.db, job, { failure: `unavailable: ${result.description}` });
          log.warn(
            { description: result.description },
            'outbox: чата нет — сообщение не отправлено',
          );
          return { status: 'skipped', reason: 'unavailable' };
        case 'rate_limited':
          throw new RateLimitedError(`Telegram просит подождать ${result.retryAfterS} с`);
      }
    }
    if (banner?.media.kind === 'bytes' && result.photoFileId !== null) {
      await rememberFileId(ctx.db, banner, result.photoFileId);
    }
    await markNotification(ctx.db, job, { sentAt: ctx.now() });
    log.info(
      { text: rendered.text, messageId: result.messageId },
      result.edited === true ? 'outbox: сообщение изменено' : 'outbox: отправлено',
    );
    return { status: 'sent', messageId: result.messageId };
  } catch (error) {
    if (attempt.lastAttempt) {
      await markNotification(ctx.db, job, {
        failure: `retries_exhausted: ${(error as Error).message}`,
      }).catch(() => {});
    }
    throw error;
  }
}
