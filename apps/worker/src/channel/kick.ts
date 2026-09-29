import { z } from 'zod';
import { lockUserAccess } from '../access/sources.ts';
import { type ChannelContext, openInvites, telegramIdOf } from './context.ts';

// channel.kick (PLAN §7.4, §10; этап 4.5): доступ закончился — удалить из канала. Ставит
// access.recompute в транзакции перехода; доступ перепроверяем под блокировкой строки `users`
// (§7.4): оплата, пришедшая после постановки задачи, удаление отменяет.
//
// Сначала отзываем неиспользованные ссылки пользователя — по старой ссылке без доступа не войти,
// потом `unbanChatMember` без `only_if_banned`: участник удалён, но после оплаты вернётся по
// новой ссылке. Не участнику unban ничего не делает — повтор задачи безопасен.

const jobSchema = z.object({ user_id: z.uuid() });

export type ChannelKickOutcome =
  | { readonly status: 'removed'; readonly revoked: number }
  | {
      readonly status: 'skipped';
      /** `protected` — владелец или администратор канала: удалить нельзя. */
      readonly reason: 'no_user' | 'has_access' | 'no_identity' | 'protected';
      readonly revoked?: number;
    }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

export async function runChannelKick(
  ctx: ChannelContext,
  data: unknown,
): Promise<ChannelKickOutcome> {
  const parsed = jobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'channel.kick: неверные данные задачи');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const userId = parsed.data.user_id;
  return ctx.db.transaction().execute(async (trx): Promise<ChannelKickOutcome> => {
    const now = ctx.now();
    const locked = await lockUserAccess(trx, userId, now);
    if (locked === undefined) return { status: 'skipped', reason: 'no_user' };
    if (locked.access.hasAccess) return { status: 'skipped', reason: 'has_access' };

    const open = await openInvites(trx, userId, ctx.chatId).execute();
    for (const { invite_link } of open) {
      await ctx.channel.revokeInvite(ctx.chatId, invite_link);
      await trx
        .updateTable('channel_invites')
        .set({ revoked_at: now })
        .where('invite_link', '=', invite_link)
        .where('revoked_at', 'is', null)
        .execute();
    }
    const revoked = open.length;

    const telegramId = await telegramIdOf(trx, userId);
    if (telegramId === undefined) return { status: 'skipped', reason: 'no_identity', revoked };
    const result = await ctx.channel.removeFromChat(ctx.chatId, telegramId);
    if (result === 'protected') {
      ctx.logger.warn(
        { userId },
        'channel.kick: владелец или администратор канала — удалить нельзя, доступа у него нет',
      );
      return { status: 'skipped', reason: 'protected', revoked };
    }
    ctx.logger.info({ userId, revoked }, 'channel.kick: удалён из канала');
    return { status: 'removed', revoked };
  });
}
