import type { ChannelRights, ExternalId } from '@tema/platform';
import type { Logger } from '../logger.ts';
import type { ChannelApi } from './context.ts';

// Права бота в канале (PLAN §7.4; этап 4.5) — при старте worker: без «Добавления участников»
// не выдать ссылку, без «Блокировки» — не удалить участника, а с Bot API 9.3 владелец может
// отключить боту `can_restrict_members`. Не хватает прав — ошибка в лог (алерт, §13.4); задачи
// при этом не выключаем: права могут вернуть, и повторы pg-boss дойдут. Смену прав на ходу
// бот видит апдейтом `my_chat_member` и пишет в свой лог (apps/bot).

/** Проверка прав; `undefined` — проверить не удалось (сеть, неверный id канала). */
export async function checkChannelRights(
  channel: Pick<ChannelApi, 'channelRights'>,
  chatId: ExternalId,
  logger: Logger,
): Promise<ChannelRights | undefined> {
  let rights: ChannelRights;
  try {
    rights = await channel.channelRights(chatId);
  } catch (err) {
    logger.error({ err, chatId }, 'channel: не удалось проверить права бота в канале');
    return undefined;
  }
  if (rights.isAdmin && rights.canInviteUsers && rights.canRestrictMembers) {
    logger.info({ chatId }, 'channel: права бота в канале в порядке');
  } else {
    logger.error(
      { chatId, rights },
      'channel: бот не администратор канала или без прав «Добавление участников» и «Блокировка» — ссылки и удаление не работают',
    );
  }
  return rights;
}
