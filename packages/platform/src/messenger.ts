/**
 * Бот платформы (PLAN §4.1, §7.1–7.4): сообщения с HTML и клавиатурой, баннеры, инвайты в
 * закрытый канал, кик. Реализация для Telegram — `packages/telegram` (messenger.ts). Сигнатуры
 * канала уточняются на этапе 4.5.
 */
import type { ExternalId, Platform } from './identity.ts';

/** Кнопка инлайн-клавиатуры: web_app (📲 Открыть приложение), url, callback (👤 Профиль, 🆘 Тех поддержка). */
export type InlineButton =
  | { readonly kind: 'web_app'; readonly text: string; readonly url: string }
  | { readonly kind: 'url'; readonly text: string; readonly url: string }
  | { readonly kind: 'callback'; readonly text: string; readonly data: string };

/** Ряды кнопок сверху вниз, например «1+2» из §7.2. */
export type InlineKeyboard = readonly (readonly InlineButton[])[];

/**
 * Баннер (§7.1, §12.8): по сохранённому id файла на платформе (`bot_assets.telegram_file_id`)
 * или байтами из нашего S3 при первой отправке, после которой id кэшируется. По URL не шлём:
 * серверам платформы пришлось бы ходить за картинкой на наш сервер в РФ.
 */
export type MediaSource =
  | { readonly kind: 'platform_file'; readonly id: string }
  | { readonly kind: 'bytes'; readonly data: Uint8Array; readonly filename: string };

export interface OutgoingMessage {
  /** Текст или подпись к фото в HTML (`parse_mode=HTML`, превью ссылок выключено — §7.1). */
  readonly html: string;
  readonly photo?: MediaSource;
  readonly keyboard?: InlineKeyboard;
}

export type SendResult =
  | {
      readonly ok: true;
      readonly messageId: string;
      /** id загруженного фото — для кэша `file_id` в `bot_assets`. */
      readonly photoFileId: string | null;
    }
  /** 403: пользователь заблокировал бота → `bot_blocked_at`, повторять не нужно (§7.2). */
  | { readonly ok: false; readonly reason: 'blocked' }
  /** Чата нет (удалённый аккаунт, неверный id): повторять не нужно. */
  | { readonly ok: false; readonly reason: 'unavailable'; readonly description: string }
  /** 429 после авто-повторов: отложить на `retryAfterS` (§7.3). */
  | { readonly ok: false; readonly reason: 'rate_limited'; readonly retryAfterS: number };

/** Бот платформы: отправка сообщений и управление закрытым каналом (§7.4). */
export interface MessengerBot {
  readonly platform: Platform;

  sendMessage(chatId: ExternalId, message: OutgoingMessage): Promise<SendResult>;

  /** Одноразовая ссылка: `member_limit=1`, без `expire_date`, `name = "u<users.id>"` (§7.4). */
  createInvite(
    chatId: ExternalId,
    options: { readonly name: string; readonly memberLimit: number },
  ): Promise<{ readonly inviteLink: string }>;

  /** Отзыв ссылки сразу после входа по ней (§7.4). */
  revokeInvite(chatId: ExternalId, inviteLink: string): Promise<void>;

  /** Состоит ли пользователь в канале — для инвайта в B6 «если ещё не в канале» (§7.2). */
  isChatMember(chatId: ExternalId, userId: ExternalId): Promise<boolean>;

  /** Удаление из канала без бана, чтобы после оплаты можно было вернуться (unban, §7.4). */
  removeFromChat(chatId: ExternalId, userId: ExternalId): Promise<void>;
}
