import type { Platform, PlatformIdentity } from './identity.ts';

/**
 * Итог проверки launch-данных для клиента API:
 * - `invalid` — данным нельзя верить (подпись, формат, нет пользователя);
 * - `expired` — подпись верна, но `auth_date` старше порога (§6.1).
 * На обе ошибки API отвечает 401, но с разными кодами: на `expired` клиенту есть смысл
 * перезапустить Mini App, на `invalid` — нет.
 */
export type AuthFailureCode = 'invalid' | 'expired';

/** Уточнение причины — для логов и метрик, клиенту не показывается. */
export type AuthFailureReason =
  | 'malformed'
  | 'hash_missing'
  | 'signature_invalid'
  | 'auth_date_invalid'
  | 'user_missing'
  | 'expired';

export interface AuthSuccess {
  readonly ok: true;
  readonly identity: PlatformIdentity;
}

export interface AuthFailure {
  readonly ok: false;
  readonly code: AuthFailureCode;
  readonly reason: AuthFailureReason;
}

export type VerifyResult = AuthSuccess | AuthFailure;

/**
 * Проверка launch-данных платформы (Telegram — initData, §6.1) → личность пользователя.
 * Реализации: `packages/telegram`; MAX — задел (§4.1).
 *
 * Ошибка проверки — обычный результат, а не исключение: так её тип виден вызывающему коду.
 * Исключение означает сбой самой проверки (баг), а не плохие данные клиента.
 */
export interface PlatformAuth {
  readonly platform: Platform;
  /** Асинхронно: у другой платформы проверка может быть асинхронной (WebCrypto, Ed25519). */
  verify(rawLaunchData: string): Promise<VerifyResult>;
}
