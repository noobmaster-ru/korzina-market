import type { ChannelRights, ExternalId, RemoveFromChatResult } from '@tema/platform';
import { type Api, GrammyError } from 'grammy';
import type { ChatMember } from 'grammy/types';

// Закрытый канал через Bot API (PLAN §7.4; этап 4.5): одноразовые ссылки, проверка участия,
// удаление без бана, права бота. Исходы, которые повторять бессмысленно (пользователя нет в
// канале, он администратор, ссылка уже недействительна), возвращаются значением; остальное —
// исключение: сеть, нет прав, 429 после повторов — задачу повторит pg-boss.

/** Состоит ли участник в чате по его записи `ChatMember`. */
export function isMemberStatus(member: ChatMember): boolean {
  switch (member.status) {
    case 'creator':
    case 'administrator':
    case 'member':
      return true;
    case 'restricted':
      return member.is_member;
    case 'left':
    case 'kicked':
      return false;
  }
}

/** 400 — Telegram не знает такого пользователя в этом чате: значит, его там нет. */
function isUnknownMember(error: GrammyError): boolean {
  return (
    error.error_code === 400 &&
    /user not found|member not found|PARTICIPANT_ID_INVALID|USER_ID_INVALID|USER_NOT_PARTICIPANT/i.test(
      error.description,
    )
  );
}

/**
 * 400 — владельца и администраторов канала удалить нельзя. Не путать с нехваткой прав у самого
 * бота («not enough rights», CHAT_ADMIN_REQUIRED): это исключение, задачу повторит pg-boss.
 */
function isProtectedMember(error: GrammyError): boolean {
  return (
    error.error_code === 400 &&
    /can't remove chat owner|is an administrator of the chat/i.test(error.description)
  );
}

/** 400 — ссылки уже нет: отозвана, истекла или удалена. */
function isGoneInvite(error: GrammyError): boolean {
  return (
    error.error_code === 400 &&
    /INVITE_HASH_(EXPIRED|INVALID)|invite link (not found|expired|revoked)/i.test(error.description)
  );
}

export async function createTelegramInvite(
  api: Api,
  chatId: ExternalId,
  options: { readonly name: string; readonly memberLimit: number },
): Promise<{ readonly inviteLink: string }> {
  // Без expire_date, как у конкурента: «действует один раз» (§7.4).
  const link = await api.createChatInviteLink(chatId, {
    name: options.name,
    member_limit: options.memberLimit,
  });
  return { inviteLink: link.invite_link };
}

export async function revokeTelegramInvite(
  api: Api,
  chatId: ExternalId,
  inviteLink: string,
): Promise<void> {
  try {
    await api.revokeChatInviteLink(chatId, inviteLink);
  } catch (error) {
    if (error instanceof GrammyError && isGoneInvite(error)) return;
    throw error;
  }
}

export async function isTelegramChatMember(
  api: Api,
  chatId: ExternalId,
  userId: ExternalId,
): Promise<boolean> {
  try {
    return isMemberStatus(await api.getChatMember(chatId, userId));
  } catch (error) {
    if (error instanceof GrammyError && isUnknownMember(error)) return false;
    throw error;
  }
}

export async function removeFromTelegramChat(
  api: Api,
  chatId: ExternalId,
  userId: ExternalId,
): Promise<RemoveFromChatResult> {
  try {
    // Без only_if_banned: участника unban удаляет из канала, но вернуться по ссылке он сможет
    // (§7.4). Не участнику — ничего не делает.
    await api.unbanChatMember(chatId, userId);
    return 'removed';
  } catch (error) {
    if (error instanceof GrammyError) {
      if (isUnknownMember(error)) return 'removed';
      if (isProtectedMember(error)) return 'protected';
    }
    throw error;
  }
}

export async function telegramChannelRights(api: Api, chatId: ExternalId): Promise<ChannelRights> {
  const me = await api.getMe();
  const member = await api.getChatMember(chatId, me.id);
  if (member.status === 'creator') {
    return { isAdmin: true, canInviteUsers: true, canRestrictMembers: true };
  }
  if (member.status === 'administrator') {
    return {
      isAdmin: true,
      canInviteUsers: member.can_invite_users,
      canRestrictMembers: member.can_restrict_members,
    };
  }
  return { isAdmin: false, canInviteUsers: false, canRestrictMembers: false };
}
