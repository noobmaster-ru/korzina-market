import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// Одноразовая ссылка редиректора оплаты `/pay/checkout?t=…` (PLAN §8.3 п. 3, §6.2). Шторка
// Mini App получает её заранее и открывает синхронно по тапу — окно жеста у `openLink` (§5.2).
// Платёж создаётся только при переходе: строки `payments` на каждое открытие шторки не нужны.
// Токен — пользователь, срок и случайный нонс под HMAC-SHA256: подделать нельзя, а нонс даёт
// ключ идемпотентности платежа — повторный переход по той же ссылке ведёт на тот же платёж.
// Ключ подписи выводится из BOT_TOKEN, как секрет initData (§6.1): отдельный секрет не нужен.

/** Сколько действует ссылка: шторка обновит её заранее (`expires_at`). */
export const PAY_LINK_TTL_S = 30 * 60;

const NONCE_BYTES = 12;
const MAC_BYTES = 32;
const UUID_BYTES = 16;
const TOKEN_BYTES = UUID_BYTES + 4 + NONCE_BYTES + MAC_BYTES;

/** Ключ подписи ссылок из токена бота. */
export function payLinkKey(botToken: string): Buffer {
  return createHmac('sha256', 'tema/pay-link/v1').update(botToken).digest();
}

export interface PayLink {
  readonly userId: string;
  /** hex нонса — ключ идемпотентности и `link_token` строки платежа. */
  readonly nonce: string;
  readonly expiresAt: Date;
}

function uuidBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replaceAll('-', ''), 'hex');
}

function uuidOf(bytes: Buffer): string {
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function signPayLink(
  key: Buffer,
  userId: string,
  now: Date,
): { token: string; expiresAt: Date } {
  const expiresAt = new Date(Math.floor(now.getTime() / 1000) * 1000 + PAY_LINK_TTL_S * 1000);
  const expiry = Buffer.alloc(4);
  expiry.writeUInt32BE(Math.floor(expiresAt.getTime() / 1000));
  const payload = Buffer.concat([uuidBytes(userId), expiry, randomBytes(NONCE_BYTES)]);
  const mac = createHmac('sha256', key).update(payload).digest();
  return { token: Buffer.concat([payload, mac]).toString('base64url'), expiresAt };
}

/** Проверка подписи и срока; `null` — подделка, искажение или срок вышел. */
export function verifyPayLink(key: Buffer, token: string, now: Date): PayLink | null {
  if (!/^[\w-]+$/.test(token)) return null;
  const bytes = Buffer.from(token, 'base64url');
  if (bytes.length !== TOKEN_BYTES) return null;
  const payload = bytes.subarray(0, TOKEN_BYTES - MAC_BYTES);
  const mac = bytes.subarray(TOKEN_BYTES - MAC_BYTES);
  if (!timingSafeEqual(mac, createHmac('sha256', key).update(payload).digest())) return null;
  const expiresAt = new Date(payload.readUInt32BE(UUID_BYTES) * 1000);
  if (expiresAt.getTime() <= now.getTime()) return null;
  return {
    userId: uuidOf(payload.subarray(0, UUID_BYTES)),
    nonce: payload.subarray(UUID_BYTES + 4).toString('hex'),
    expiresAt,
  };
}
