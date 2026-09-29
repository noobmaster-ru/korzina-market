import { toExternalId } from '@tema/platform';
import { z } from 'zod';
import { type ChannelContext, telegramIdOf } from './context.ts';

// channel.revoke (PLAN §7.4, §10; этап 4.5): вошли по ссылке бота (апдейт `chat_member`, ставит
// apps/bot) — отмечаем вход (`used_by`, `used_at`) и сразу отзываем ссылку: `member_limit = 1`
// ограничивает только одновременных участников, и вышедший освободил бы место следующему.
// Ссылки не из `channel_invites` (их создал владелец или другой администратор) не трогаем.
// Вошёл не тот, кому выдали (ссылку переслали), — только предупреждение в лог: удаление
// «чужих» выключено (§19 п. 11).

const jobSchema = z.object({
  chat_id: z.number().int(),
  invite_link: z.url(),
  used_by: z.number().int().positive(),
});

export type ChannelRevokeOutcome =
  | { readonly status: 'revoked'; readonly userId: string; readonly foreign: boolean }
  | { readonly status: 'skipped'; readonly reason: 'unknown_link' }
  | { readonly status: 'failed'; readonly reason: 'invalid_job' };

export async function runChannelRevoke(
  ctx: ChannelContext,
  data: unknown,
): Promise<ChannelRevokeOutcome> {
  const parsed = jobSchema.safeParse(data);
  if (!parsed.success) {
    ctx.logger.error({ issues: parsed.error.issues }, 'channel.revoke: неверные данные задачи');
    return { status: 'failed', reason: 'invalid_job' };
  }
  const chatId = toExternalId(parsed.data.chat_id);
  const usedBy = toExternalId(parsed.data.used_by);
  const link = parsed.data.invite_link;
  const now = ctx.now();

  // Вход отмечаем один раз: повтор задачи (отзыв не прошёл) не перезапишет первого вошедшего.
  await ctx.db
    .updateTable('channel_invites')
    .set({ used_by: usedBy, used_at: now })
    .where('invite_link', '=', link)
    .where('chat_id', '=', chatId)
    .where('used_at', 'is', null)
    .execute();
  const invite = await ctx.db
    .selectFrom('channel_invites')
    .select(['user_id', 'used_by', 'revoked_at'])
    .where('invite_link', '=', link)
    .where('chat_id', '=', chatId)
    .executeTakeFirst();
  if (invite === undefined) return { status: 'skipped', reason: 'unknown_link' };

  if (invite.revoked_at === null) {
    await ctx.channel.revokeInvite(chatId, link);
    await ctx.db
      .updateTable('channel_invites')
      .set({ revoked_at: now })
      .where('invite_link', '=', link)
      .where('revoked_at', 'is', null)
      .execute();
  }
  const foreign = invite.used_by !== (await telegramIdOf(ctx.db, invite.user_id));
  if (foreign) {
    ctx.logger.warn(
      { userId: invite.user_id },
      'channel.revoke: по ссылке вошёл не тот, кому её выдали (ссылку переслали)',
    );
  } else {
    ctx.logger.info({ userId: invite.user_id }, 'channel.revoke: вход по ссылке, ссылка отозвана');
  }
  return { status: 'revoked', userId: invite.user_id, foreign };
}
