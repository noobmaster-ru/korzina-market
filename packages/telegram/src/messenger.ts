import type {
  ExternalId,
  InlineButton,
  InlineKeyboard,
  MessengerBot,
  OutgoingMessage,
  SendResult,
} from '@tema/platform';
import { type Api, GrammyError, InputFile } from 'grammy';
import type { InlineKeyboardButton, InlineKeyboardMarkup } from 'grammy/types';
import {
  createTelegramInvite,
  isTelegramChatMember,
  removeFromTelegramChat,
  revokeTelegramInvite,
  telegramChannelRights,
} from './channel.ts';

// Отправка сообщений бота в Telegram (PLAN §7.1, §7.2): HTML (`parse_mode=HTML`), превью ссылок
// выключено [скрин], баннер — фото с подписью. Исходы, которые повторять бессмысленно (бот
// заблокирован, чата нет), возвращаются значением: их учитывает outbox (§7.2). Остальное —
// исключение: сеть, 5xx после повторов, 429 дольше минуты — задачу повторит pg-boss.

/** Кнопка в формате Bot API: web_app — Mini App, url — ссылка, callback — ответ боту. */
function toButton(button: InlineButton): InlineKeyboardButton {
  if (button.kind === 'web_app') return { text: button.text, web_app: { url: button.url } };
  if (button.kind === 'url') return { text: button.text, url: button.url };
  return { text: button.text, callback_data: button.data };
}

/** Клавиатура сообщения: ряды сверху вниз, например «1+2» (§7.2). */
export function toInlineKeyboardMarkup(keyboard: InlineKeyboard): InlineKeyboardMarkup {
  return { inline_keyboard: keyboard.map((row) => row.map(toButton)) };
}

/** 403 — бот заблокирован или аккаунт удалён: писать этому пользователю больше нельзя. */
function isBlocked(error: GrammyError): boolean {
  return error.error_code === 403;
}

/** 400 — чата нет: неверный id или пользователь ни разу не писал боту. */
function isUnavailable(error: GrammyError): boolean {
  return (
    error.error_code === 400 &&
    /chat not found|user not found|PEER_ID_INVALID/i.test(error.description)
  );
}

export async function sendTelegramMessage(
  api: Api,
  chatId: ExternalId,
  message: OutgoingMessage,
): Promise<SendResult> {
  const replyMarkup =
    message.keyboard === undefined
      ? {}
      : { reply_markup: toInlineKeyboardMarkup(message.keyboard) };
  try {
    if (message.photo !== undefined) {
      const photo =
        message.photo.kind === 'platform_file'
          ? message.photo.id
          : new InputFile(message.photo.data, message.photo.filename);
      const sent = await api.sendPhoto(chatId, photo, {
        caption: message.html,
        parse_mode: 'HTML',
        ...replyMarkup,
      });
      // Самый большой размер: его id годится для повторной отправки того же фото.
      return {
        ok: true,
        messageId: String(sent.message_id),
        photoFileId: sent.photo?.at(-1)?.file_id ?? null,
      };
    }
    const sent = await api.sendMessage(chatId, message.html, {
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
      ...replyMarkup,
    });
    return { ok: true, messageId: String(sent.message_id), photoFileId: null };
  } catch (error) {
    if (error instanceof GrammyError) {
      if (isBlocked(error)) return { ok: false, reason: 'blocked' };
      if (isUnavailable(error)) {
        return { ok: false, reason: 'unavailable', description: error.description };
      }
      if (error.error_code === 429) {
        // auto-retry ждёт до минуты (retry.ts); дольше — задачу повторит pg-boss.
        return {
          ok: false,
          reason: 'rate_limited',
          retryAfterS: error.parameters.retry_after ?? 1,
        };
      }
    }
    throw error;
  }
}

/** `MessengerBot` поверх `Api` grammY: сообщения (§7.2, §7.3) и закрытый канал (§7.4). */
export function telegramMessenger(api: Api): MessengerBot {
  return {
    platform: 'telegram',
    sendMessage: (chatId, message) => sendTelegramMessage(api, chatId, message),
    createInvite: (chatId, options) => createTelegramInvite(api, chatId, options),
    revokeInvite: (chatId, inviteLink) => revokeTelegramInvite(api, chatId, inviteLink),
    isChatMember: (chatId, userId) => isTelegramChatMember(api, chatId, userId),
    removeFromChat: (chatId, userId) => removeFromTelegramChat(api, chatId, userId),
    channelRights: (chatId) => telegramChannelRights(api, chatId),
  };
}
