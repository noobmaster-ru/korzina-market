/**
 * Бот платформы (PLAN §4.1, §7.1–7.4): сообщения с HTML и клавиатурой, баннеры, инвайты в
 * закрытый канал, кик. Реализация для Telegram — `packages/telegram` (messenger.ts, channel.ts).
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

/**
 * Правка своего сообщения (текст и клавиатура): «🔁 Обновить ссылку» меняет ссылку в том же B5
 * (решение заказчика 30.09.2026). Свои сообщения бот правит без срока; не вышло (сообщение
 * удалено, нет прав) — `not_editable`, тогда шлём новое.
 */
export type EditResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: 'not_editable'; readonly description: string }
  | Extract<SendResult, { readonly ok: false }>;

/** Права бота в закрытом канале (§7.4): без них не выдать ссылку и не удалить участника. */
export interface ChannelRights {
  /** Бот — администратор (или владелец) канала; иначе права ниже — `false`. */
  readonly isAdmin: boolean;
  /** Создавать и отзывать ссылки-приглашения. */
  readonly canInviteUsers: boolean;
  /** Удалять участников (unban). С Bot API 9.3 владелец может отключить это право боту. */
  readonly canRestrictMembers: boolean;
}

export type RemoveFromChatResult =
  /** Пользователя в канале нет — удалён сейчас или не состоял; вернуться может по ссылке. */
  | 'removed'
  /** Владелец или администратор канала: удалить нельзя, повторять бессмысленно. */
  | 'protected';

/** Бот платформы: отправка сообщений и управление закрытым каналом (§7.4). */
export interface MessengerBot {
  readonly platform: Platform;

  sendMessage(chatId: ExternalId, message: OutgoingMessage): Promise<SendResult>;

  /** Правка текстового сообщения бота: новый текст и клавиатура (фото не меняется). */
  editMessage(
    chatId: ExternalId,
    messageId: string,
    message: Omit<OutgoingMessage, 'photo'>,
  ): Promise<EditResult>;

  /**
   * Одноразовая ссылка: `member_limit=1`, без `expire_date` (§7.4). `name` видит только
   * администратор канала, у Telegram — до 32 символов.
   */
  createInvite(
    chatId: ExternalId,
    options: { readonly name: string; readonly memberLimit: number },
  ): Promise<{ readonly inviteLink: string }>;

  /**
   * Отзыв ссылки: сразу после входа по ней и при окончании доступа (§7.4). Уже отозванная
   * ссылка — не ошибка.
   */
  revokeInvite(chatId: ExternalId, inviteLink: string): Promise<void>;

  /** Состоит ли пользователь в канале: ссылку тому, кто уже там, не выдаём (§7.4, B6 §7.2). */
  isChatMember(chatId: ExternalId, userId: ExternalId): Promise<boolean>;

  /** Удаление из канала без бана, чтобы после оплаты можно было вернуться (unban, §7.4). */
  removeFromChat(chatId: ExternalId, userId: ExternalId): Promise<RemoveFromChatResult>;

  /** Права бота в канале — проверка при старте worker (§7.4). */
  channelRights(chatId: ExternalId): Promise<ChannelRights>;
}
