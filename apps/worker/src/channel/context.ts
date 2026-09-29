import type { Database, PgBossSender } from '@tema/db';
import type { ExternalId, MessengerBot } from '@tema/platform';
import type { Logger } from '../logger.ts';

// Закрытый канал (PLAN §7.4; этап 4.5): общее для задач `channel.invite`, `channel.kick` и
// `channel.revoke`. Методы канала — `MessengerBot` (@tema/platform), для Telegram —
// `telegramMessenger` из @tema/telegram/bot-api; в тестах подменяются.

export type ChannelApi = Pick<
  MessengerBot,
  'createInvite' | 'revokeInvite' | 'isChatMember' | 'removeFromChat' | 'channelRights'
>;

export interface ChannelContext {
  readonly db: Database;
  readonly boss: PgBossSender;
  readonly channel: ChannelApi;
  /** Канал (TG_CHANNEL_ID). */
  readonly chatId: ExternalId;
  readonly logger: Logger;
  readonly now: () => Date;
}

/**
 * Имя ссылки — `users.id` без дефисов (§7.4: «u<users.id>»): у Telegram имя не длиннее
 * 32 символов, а uuid с префиксом — 37. Видит его только администратор канала.
 */
export function inviteName(userId: string): string {
  return userId.replaceAll('-', '');
}

/** Telegram id пользователя (`user_identities`); `undefined` — Telegram у него нет. */
export async function telegramIdOf(db: Database, userId: string): Promise<ExternalId | undefined> {
  const identity = await db
    .selectFrom('user_identities')
    .select('external_id')
    .where('user_id', '=', userId)
    .where('platform', '=', 'telegram')
    .executeTakeFirst();
  return identity?.external_id;
}

/** Выданные пользователю ссылки в канал, по которым ещё не входили и которые не отозваны. */
export function openInvites(db: Database, userId: string, chatId: ExternalId) {
  return db
    .selectFrom('channel_invites')
    .select(['invite_link', 'created_at'])
    .where('user_id', '=', userId)
    .where('chat_id', '=', chatId)
    .where('used_at', 'is', null)
    .where('revoked_at', 'is', null)
    .orderBy('created_at', 'desc');
}
