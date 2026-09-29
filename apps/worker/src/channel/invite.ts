import { enqueueOutbox } from '@tema/db';
import { z } from 'zod';
import { lockUserAccess } from '../access/sources.ts';
import { type ChannelContext, inviteName, openInvites, telegramIdOf } from './context.ts';

// channel.invite (PLAN §7.4, §10; этап 4.5): одноразовая ссылка в закрытый канал, когда у
// пользователя появился доступ — старт триала (apps/bot) или оплата (access.recompute, этап 5).
// Кто в канал во время триала — по `access_until`, как весь доступ (§19 п. 11).
//
// Под блокировкой строки `users` (src/access/sources.ts): доступ ещё есть, в канале человека нет
// → ссылка `member_limit = 1` без срока → `channel_invites` и сообщение `invite` в outbox с
// учётом (`notifications_sent`, ref — ссылка) в той же транзакции. Повтор задачи берёт открытую
// ссылку, а не создаёт новую: второго сообщения не будет. Если транзакция откатилась после
// createChatInviteLink, созданная ссылка остаётся в Telegram никому не отправленной.

const jobSchema = z.object({ user_id: z.uuid() });

export type ChannelInviteOutcome =
  | {
      readonly status: 'invited';
      readonly inviteLink: string;
      /** Ссылка создана сейчас; `false` — взята открытая (повтор задачи). */
      readonly created: boolean;
      /** Сообщение поставлено; `false` — эту ссылку уже отправляли. */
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
  const userId = parsed.data.user_id;
  return ctx.db.transaction().execute(async (trx): Promise<ChannelInviteOutcome> => {
    const locked = await lockUserAccess(trx, userId, ctx.now());
    if (locked === undefined) return { status: 'skipped', reason: 'no_user' };
    if (!locked.access.hasAccess) return { status: 'skipped', reason: 'no_access' };
    const telegramId = await telegramIdOf(trx, userId);
    if (telegramId === undefined) return { status: 'skipped', reason: 'no_identity' };
    if (await ctx.channel.isChatMember(ctx.chatId, telegramId)) {
      return { status: 'skipped', reason: 'already_member' };
    }

    const open = await openInvites(trx, userId, ctx.chatId).executeTakeFirst();
    let inviteLink = open?.invite_link;
    const created = inviteLink === undefined;
    if (inviteLink === undefined) {
      ({ inviteLink } = await ctx.channel.createInvite(ctx.chatId, {
        name: inviteName(userId),
        memberLimit: 1,
      }));
      await trx
        .insertInto('channel_invites')
        .values({ invite_link: inviteLink, user_id: userId, chat_id: ctx.chatId })
        .execute();
    }
    const queued = await enqueueOutbox(ctx.boss, trx, {
      user_id: userId,
      kind: 'invite',
      priority: 'transactional',
      notification: { kind: 'invite', ref: inviteLink },
      invite_link: inviteLink,
    });
    ctx.logger.info({ userId, created, queued }, 'channel.invite: ссылка в канал выдана');
    return { status: 'invited', inviteLink, created, queued };
  });
}
