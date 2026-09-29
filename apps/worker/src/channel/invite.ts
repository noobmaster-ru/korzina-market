import { enqueueOutbox, JOB_QUEUES, kyselyJobExecutor } from '@tema/db';
import { z } from 'zod';
import { lockUserAccess } from '../access/sources.ts';
import { type ChannelContext, inviteName, openInvites, telegramIdOf } from './context.ts';

// channel.invite (PLAN §7.4, §10; этапы 4.5, 5.1): одноразовая ссылка в закрытый канал, когда у
// пользователя появился доступ — старт триала (apps/bot), оплата (`applyPayment`) или пересчёт.
// Кто в канал во время триала — по `access_until`, как весь доступ (§19 п. 11).
//
// Под блокировкой строки `users` (src/access/sources.ts): доступ ещё есть, в канале человека нет
// → ссылка `member_limit = 1` без срока → `channel_invites` и сообщение `invite` в outbox с
// учётом (`notifications_sent`, ref — ссылка) в той же транзакции. Повтор задачи берёт открытую
// ссылку, а не создаёт новую: второго сообщения не будет. Если транзакция откатилась после
// createChatInviteLink, созданная ссылка остаётся в Telegram никому не отправленной.
//
// С `b6_payment_id` (оплата) вместо отдельного `invite` уходит B6 «оплата произведена успешно»
// [9290]: ссылка внутри, если человека нет в канале, иначе без неё; учёт — B6 по платежу, а
// ссылка закрывается попутно (`covers`). B6 не ждёт канала: Telegram не ответил — B6 без ссылки
// сразу, а ссылку выдаст обычная задача `channel.invite` со своими повторами.

const jobSchema = z.object({ user_id: z.uuid(), b6_payment_id: z.uuid().optional() });

export type ChannelInviteOutcome =
  | {
      readonly status: 'invited';
      readonly inviteLink: string;
      /** Ссылка создана сейчас; `false` — взята открытая (повтор задачи). */
      readonly created: boolean;
      /** Сообщение поставлено; `false` — эту ссылку (или это B6) уже отправляли. */
      readonly queued: boolean;
      /** Ссылка ушла внутри B6. */
      readonly b6: boolean;
    }
  | {
      /** B6 без ссылки: человек уже в канале или Telegram не ответил (ссылка — позже). */
      readonly status: 'announced';
      readonly reason: 'already_member' | 'channel_unavailable';
      readonly queued: boolean;
    }
  | {
      readonly status: 'skipped';
      readonly reason: 'no_user' | 'no_access' | 'no_identity' | 'already_member';
    }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

export async function runChannelInvite(
  ctx: ChannelContext,
  data: unknown,
): Promise<ChannelInviteOutcome> {
  const parsed = jobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'channel.invite: неверные данные задачи');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const { user_id: userId, b6_payment_id: paymentId } = parsed.data;
  return ctx.db.transaction().execute(async (trx): Promise<ChannelInviteOutcome> => {
    const locked = await lockUserAccess(trx, userId, ctx.now());
    if (locked === undefined) return { status: 'skipped', reason: 'no_user' };
    // Доступа уже нет (например, платёж вернули) — ни ссылки, ни B6.
    if (!locked.access.hasAccess) return { status: 'skipped', reason: 'no_access' };
    const telegramId = await telegramIdOf(trx, userId);
    if (telegramId === undefined) return { status: 'skipped', reason: 'no_identity' };

    const announce = (paymentRowId: string, inviteLink?: string) =>
      enqueueOutbox(ctx.boss, trx, {
        user_id: userId,
        kind: 'b6',
        priority: 'transactional',
        notification: { kind: 'b6', ref: paymentRowId },
        ...(inviteLink === undefined
          ? {}
          : { invite_link: inviteLink, covers: [{ kind: 'invite' as const, ref: inviteLink }] }),
      });
    const withoutChannel = async (
      paymentRowId: string,
      error: unknown,
    ): Promise<ChannelInviteOutcome> => {
      ctx.logger.warn(
        { err: error, userId },
        'channel.invite: Telegram не ответил — B6 без ссылки, ссылка отдельной задачей',
      );
      const queued = await announce(paymentRowId);
      await ctx.boss.send(
        JOB_QUEUES.channelInvite,
        { user_id: userId },
        { db: kyselyJobExecutor(trx) },
      );
      return { status: 'announced', reason: 'channel_unavailable', queued };
    };

    let member: boolean;
    try {
      member = await ctx.channel.isChatMember(ctx.chatId, telegramId);
    } catch (error) {
      if (paymentId === undefined) throw error;
      return withoutChannel(paymentId, error);
    }
    if (member) {
      if (paymentId === undefined) return { status: 'skipped', reason: 'already_member' };
      return { status: 'announced', reason: 'already_member', queued: await announce(paymentId) };
    }

    const open = await openInvites(trx, userId, ctx.chatId).executeTakeFirst();
    let inviteLink = open?.invite_link;
    const created = inviteLink === undefined;
    if (inviteLink === undefined) {
      try {
        ({ inviteLink } = await ctx.channel.createInvite(ctx.chatId, {
          name: inviteName(userId),
          memberLimit: 1,
        }));
      } catch (error) {
        if (paymentId === undefined) throw error;
        return withoutChannel(paymentId, error);
      }
      await trx
        .insertInto('channel_invites')
        .values({ invite_link: inviteLink, user_id: userId, chat_id: ctx.chatId })
        .execute();
    }
    const queued =
      paymentId === undefined
        ? await enqueueOutbox(ctx.boss, trx, {
            user_id: userId,
            kind: 'invite',
            priority: 'transactional',
            notification: { kind: 'invite', ref: inviteLink },
            invite_link: inviteLink,
          })
        : await announce(paymentId, inviteLink);
    ctx.logger.info(
      { userId, created, queued, b6: paymentId !== undefined },
      'channel.invite: ссылка в канал выдана',
    );
    return { status: 'invited', inviteLink, created, queued, b6: paymentId !== undefined };
  });
}
