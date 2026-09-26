/**
 * ЧЕРНОВИК: сигнатуры уточняются на этапе 4 (PLAN §7). Здесь только то, что прямо следует
 * из §4.1, §7.1–7.4: сообщения с HTML и клавиатурой, баннеры, инвайты в закрытый канал, кик.
 * Реализация для Telegram появится в `packages/telegram`.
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
 * или по URL при первой отправке, после которой id кэшируется.
 */
export type MediaSource =
  | { readonly kind: 'platform_file'; readonly id: string }
  | { readonly kind: 'url'; readonly url: string };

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
