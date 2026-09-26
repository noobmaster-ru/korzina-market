import { z } from 'zod';

/**
 * Сессионный токен: opaque, хранится в Valkey (§6.1). Ожидаем base64url от 256 бит
 * (43 символа); допускаем 32–256 символов, чтобы не завязываться на генератор.
 */
export const sessionTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{32,256}$/);

/** `Authorization: tma <initDataRaw>` — только для bootstrap (§6.1 п. 1). */
export function tmaAuthorization(initDataRaw: string): string {
  return `tma ${initDataRaw}`;
}

/** `Authorization: Bearer <token>` — все запросы после bootstrap (§6.1 п. 3). */
export function bearerAuthorization(token: string): string {
  return `Bearer ${token}`;
}

export type ParsedAuthorization =
  | { readonly scheme: 'tma'; readonly initDataRaw: string }
  | { readonly scheme: 'bearer'; readonly token: string };

/**
 * Разбирает заголовок `Authorization`. Схема без учёта регистра (RFC 9110 §11.1).
 * `null` — заголовка нет, схема чужая или значение не по формату: сервер отвечает 401.
 * Подпись initData здесь не проверяется — это делает `PlatformAuth`.
 */
export function parseAuthorization(header: string | null | undefined): ParsedAuthorization | null {
  if (!header) {
    return null;
  }
  const match = /^([A-Za-z]+) +(\S+)$/.exec(header.trim());
  if (match === null) {
    return null;
  }
  const scheme = (match[1] as string).toLowerCase();
  const value = match[2] as string;
  if (scheme === 'tma') {
    return { scheme: 'tma', initDataRaw: value };
  }
  if (scheme === 'bearer' && sessionTokenSchema.safeParse(value).success) {
    return { scheme: 'bearer', token: value };
  }
  return null;
}
