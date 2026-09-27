import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';

// Пароли админов (PLAN §11): argon2id с параметрами @node-rs/argon2 по умолчанию
// (m = 19 МиБ, t = 2, p = 1 — минимум OWASP для argon2id). PHC-строка в `admin_users.password_hash`.

/** Длина пароля [уточнить]: не короче 12 символов; верхняя граница — как в контракте входа. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 1024;

export async function hashPassword(password: string): Promise<string> {
  return hash(password);
}

/** Сверка пароля с PHC-строкой. Битая строка — `false`, а не исключение. */
export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Хеш случайного пароля для входа с несуществующим email: проверка идёт столько же, сколько
 * настоящая, и по времени ответа нельзя узнать, есть ли такой админ.
 */
export function dummyPasswordHash(): Promise<string> {
  dummyHash ??= hash(randomBytes(32).toString('base64url'));
  return dummyHash;
}

/** Проблема пароля или `null`. Кроме длины, правил нет [уточнить политику паролей]. */
export function passwordProblem(password: string): string | null {
  const length = [...password].length;
  if (length < PASSWORD_MIN_LENGTH) return `пароль короче ${PASSWORD_MIN_LENGTH} символов`;
  if (length > PASSWORD_MAX_LENGTH) return `пароль длиннее ${PASSWORD_MAX_LENGTH} символов`;
  return null;
}

/** Случайный пароль для CLI: 24 символа base64url (144 бита). */
export function generatePassword(): string {
  return randomBytes(18).toString('base64url');
}
