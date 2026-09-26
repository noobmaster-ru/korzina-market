import { createHash, timingSafeEqual } from 'node:crypto';
import {
  type AuthFailure,
  type AuthFailureReason,
  type PlatformAuth,
  type PlatformIdentity,
  toExternalId,
  type VerifyResult,
} from '@tema/platform';
import { hashToken, sign, signData } from '@tma.js/init-data-node';

/** Порог `auth_date` по умолчанию — 24 ч (§6.1): Telegram Desktop кэширует initData. */
export const DEFAULT_INIT_DATA_MAX_AGE_S = 86_400;

/**
 * Реальная initData — 1–4 КБ; Node и так режет заголовки больше 16 КБ.
 * Отсекаем мусор до HMAC и разбора JSON.
 */
const MAX_INIT_DATA_LENGTH = 16_384;

export interface TelegramAuthOptions {
  readonly botToken: string;
  /** Порог `auth_date` в секундах (конфиг `INIT_DATA_MAX_AGE_S`). */
  readonly maxAgeSeconds?: number;
  /** Часы в миллисекундах — для тестов. */
  readonly now?: () => number;
}

/** Подпись initData — HMAC-SHA256 в hex; библиотека формирует её в нижнем регистре. */
const INIT_DATA_HASH_RE = /^[0-9a-f]{64}$/;

/**
 * `PlatformAuth` для Telegram: HMAC-SHA256 initData через `@tma.js/init-data-node` (§6.1, §15).
 *
 * HMAC считает библиотека (`signData`), а `validate` не используем:
 * - в 2.0.8 он сравнивает подпись обычным `===` (утечка по времени, CWE-208), мы — `timingSafeEqual`;
 * - он проверяет срок раньше подписи, и подделка со старым `auth_date` получила бы «expired»
 *   вместо «invalid». У нас срок проверяется только после подписи.
 * Строку для подписи собираем ровно как `validateFp` библиотеки: все пары `key=value`, кроме
 * `hash`, по возрастанию, через `\n` (паритет закреплён тестами на векторах `sign()`).
 * Пользователя разбираем сами, а не через `parse`: `parse` требует параметр `signature`
 * (Ed25519 для третьих сторон), который для HMAC-проверки не нужен. `initDataUnsafe` не используем.
 */
export function createTelegramAuth(options: TelegramAuthOptions): PlatformAuth {
  const maxAgeSeconds = options.maxAgeSeconds ?? DEFAULT_INIT_DATA_MAX_AGE_S;
  if (!Number.isFinite(maxAgeSeconds) || maxAgeSeconds <= 0) {
    // Проверку срока отключать не даём (в `validate` библиотеки 0 означал бы именно это).
    throw new RangeError('maxAgeSeconds должен быть положительным числом секунд');
  }
  if (!options.botToken) {
    throw new Error('botToken не задан');
  }
  // Храним только производный ключ HMAC("WebAppData", token), а не сам токен. ArrayBuffer —
  // формат ключа `signData` (тип Text): без разбора hex на каждый запрос.
  const secretKey: ArrayBuffer = new Uint8Array(hashToken(options.botToken)).buffer;
  const now = options.now ?? Date.now;

  return {
    platform: 'telegram',
    // async: неожиданный сбой проверки приходит rejected-промисом, а не синхронным throw.
    async verify(rawLaunchData) {
      return verifyInitData(rawLaunchData, secretKey, maxAgeSeconds, now());
    },
  };
}

function fail(code: AuthFailure['code'], reason: AuthFailureReason): AuthFailure {
  return { ok: false, code, reason };
}

function verifyInitData(
  raw: string,
  secretKey: ArrayBuffer,
  maxAgeSeconds: number,
  nowMs: number,
): VerifyResult {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_INIT_DATA_LENGTH) {
    return fail('invalid', 'malformed');
  }

  const params = new URLSearchParams(raw);
  const signatureFailure = checkSignature(params, secretKey);
  if (signatureFailure !== null) {
    return fail('invalid', signatureFailure);
  }

  // Дальше данные подписаны Telegram.
  const authDateS = Number(params.get('auth_date'));
  if (!Number.isSafeInteger(authDateS) || authDateS <= 0) {
    return fail('invalid', 'auth_date_invalid');
  }
  if (nowMs - authDateS * 1000 > maxAgeSeconds * 1000) {
    return fail('expired', 'expired');
  }

  const user = parseUser(params.get('user'));
  if (user === null) {
    return fail('invalid', 'user_missing');
  }

  const identity: PlatformIdentity = {
    platform: 'telegram',
    externalId: toExternalId(user.id),
    username: optionalString(user.username),
    firstName: optionalString(user.first_name),
    lastName: optionalString(user.last_name),
    languageCode: optionalString(user.language_code),
    // Telegram присылает флаг только когда он true.
    allowsWriteToPm: user.allows_write_to_pm === true,
    authDate: new Date(authDateS * 1000),
    launchDataHash: createHash('sha256').update(raw).digest('hex'),
  };
  return { ok: true, identity };
}

/**
 * Проверка подписи с теми же кодами и в том же порядке, что у `validateFp` из
 * `@tma.js/init-data-node` 2.0.8: нет `hash` → нет разбираемого `auth_date` → подпись.
 * Возвращает `null`, если подпись верна.
 */
function checkSignature(
  params: URLSearchParams,
  secretKey: ArrayBuffer,
): 'hash_missing' | 'auth_date_invalid' | 'signature_invalid' | null {
  let hash = '';
  let hasAuthDate = false;
  const pairs: string[] = [];
  // Как в библиотеке: при повторе ключа `hash` берётся последний, а все остальные пары
  // (включая повторы) входят в подписываемую строку.
  for (const [key, value] of params) {
    if (key === 'hash') {
      hash = value;
      continue;
    }
    if (key === 'auth_date' && !Number.isNaN(Number.parseInt(value, 10))) {
      hasAuthDate = true;
    }
    pairs.push(`${key}=${value}`);
  }
  if (hash === '') {
    return 'hash_missing';
  }
  if (!hasAuthDate) {
    return 'auth_date_invalid';
  }
  // Формат проверяем до сравнения: Buffer.from(…, 'hex') молча отбрасывает невалидный хвост.
  // Регистр важен, как и в `===` библиотеки: Telegram присылает hex в нижнем регистре.
  if (!INIT_DATA_HASH_RE.test(hash)) {
    return 'signature_invalid';
  }
  pairs.sort();
  const expected = signData(pairs.join('\n'), secretKey, { tokenHashed: true });
  // Сравнение за постоянное время: длины равны (32 байта) — проверено регуляркой выше.
  return timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(hash, 'hex'))
    ? null
    : 'signature_invalid';
}

interface RawUser {
  readonly id: number;
  readonly [key: string]: unknown;
}

function parseUser(json: string | null): RawUser | null {
  if (json === null) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const id = (value as { id?: unknown }).id;
  // Telegram гарантирует не больше 52 значащих бит — number без потери точности.
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return null;
  }
  return value as RawUser;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Данные для подписи: формат `sign` из `@tma.js/init-data-node` (snake_case, как в initData). */
export type InitDataToSign = Parameters<typeof sign>[0];

/**
 * Подписывает initData токеном бота — для тестов и dev-мока Mini App вне Telegram.
 * Результат — строка для заголовка `Authorization: tma <initDataRaw>`.
 */
export function signInitData(
  data: InitDataToSign,
  botToken: string,
  authDate: Date = new Date(),
): string {
  return sign(data, botToken, authDate);
}
