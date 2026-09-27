import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';

// Второй фактор входа в админку (PLAN §11): TOTP по RFC 6238 — SHA-1, 6 цифр, шаг 30 с
// (так понимают все приложения-аутентификаторы). Окно ±1 шаг на расхождение часов.
// Один код не принимается дважды: `admin_users.totp_last_step` (RFC 6238 §5.2).
//
// Секрет в БД хранится как есть (base32) или, если задан ADMIN_TOTP_KEY, зашифрованным
// AES-256-GCM: `enc:v1:<iv>.<шифртекст>.<тег>` (base64url). Дамп БД без ключа из sops не
// даёт второго фактора [уточнить: включать ли на проде].

export const TOTP_PERIOD_S = 30;
export const TOTP_DIGITS = 6;
/** Окно проверки: текущий шаг и по одному соседнему. */
export const TOTP_WINDOW = 1;
/** Размер секрета — 160 бит, как рекомендует RFC 4226 §4. */
const SECRET_BYTES = 20;

const SEALED_PREFIX = 'enc:v1:';
/** AAD шифра: шифртекст не переносится в другое поле или другую версию формата. */
const SEALED_AAD = Buffer.from('tema:admin_users.totp_secret:v1');

/** Новый секрет TOTP (base32). */
export function generateTotpSecret(): string {
  return new Secret({ size: SECRET_BYTES }).base32;
}

/**
 * `otpauth://` URI для приложения-аутентификатора (Google Authenticator, Aegis, 1Password…):
 * его показывают один раз при создании админа (QR — например, `qrencode -t ansiutf8`).
 */
export function totpUri(options: {
  readonly secret: string;
  readonly account: string;
  readonly issuer: string;
}): string {
  return new TOTP({
    issuer: options.issuer,
    label: options.account,
    secret: Secret.fromBase32(options.secret),
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_S,
  }).toString();
}

/** Код для момента `at` — тестам и самопроверке CLI. */
export function totpCode(secret: string, at: Date): string {
  return TOTP.generate({
    secret: Secret.fromBase32(secret),
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_S,
    timestamp: at.getTime(),
  });
}

/** Номер 30-секундного шага для момента `at`. */
export function totpStep(at: Date): number {
  return TOTP.counter({ period: TOTP_PERIOD_S, timestamp: at.getTime() });
}

/**
 * Проверка кода: номер принятого шага или `null`. Шаг не больше `lastStep` — повтор уже
 * использованного (или более старого) кода, он не принимается.
 */
export function verifyTotp(options: {
  readonly secret: string;
  readonly code: string;
  readonly at: Date;
  readonly lastStep: number | null;
}): number | null {
  const delta = TOTP.validate({
    token: options.code,
    secret: Secret.fromBase32(options.secret),
    digits: TOTP_DIGITS,
    period: TOTP_PERIOD_S,
    timestamp: options.at.getTime(),
    window: TOTP_WINDOW,
  });
  if (delta === null) return null;
  const step = totpStep(options.at) + delta;
  if (options.lastStep !== null && step <= options.lastStep) return null;
  return step;
}

/** Секрет для записи в БД: зашифрованный, если есть ключ. */
export function sealTotpSecret(secret: string, key: Buffer | null): string {
  if (key === null) return secret;
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(SEALED_AAD);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const parts = [iv, encrypted, cipher.getAuthTag()].map((part) => part.toString('base64url'));
  return `${SEALED_PREFIX}${parts.join('.')}`;
}

/**
 * Секрет из БД. Зашифрованный без ключа или с чужим ключом — ошибка конфигурации (вход
 * отвечает 500 и пишет её в лог), а не «неверный код».
 */
export function openTotpSecret(stored: string, key: Buffer | null): string {
  if (!stored.startsWith(SEALED_PREFIX)) return stored;
  if (key === null) {
    throw new Error('admin: секрет TOTP зашифрован, а ADMIN_TOTP_KEY не задан');
  }
  const [iv, encrypted, tag, ...rest] = stored.slice(SEALED_PREFIX.length).split('.');
  if (iv === undefined || encrypted === undefined || tag === undefined || rest.length > 0) {
    throw new Error('admin: повреждённый зашифрованный секрет TOTP');
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAAD(SEALED_AAD);
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(encrypted, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw new Error('admin: секрет TOTP не расшифровывается ключом ADMIN_TOTP_KEY');
  }
}
