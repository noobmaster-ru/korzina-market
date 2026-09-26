/**
 * Платформа, через которую пришёл пользователь (PLAN §4.1, решение 10).
 * Сейчас реализован только Telegram; `max` — задел, без реализации.
 */
export type Platform = 'telegram' | 'max';

export const PLATFORMS = ['telegram', 'max'] as const satisfies readonly Platform[];

/**
 * Внешний id пользователя или чата на платформе. В БД — `user_identities.external_id bigint` (§9).
 *
 * В JS — целое `number`, а не `bigint` или строка:
 * - `packages/db` читает `int8` как `number` с проверкой `Number.isSafeInteger`: один тип во всём
 *   коде, и сравнение `===` не ломается о `'1' !== 1`;
 * - Telegram гарантирует для id пользователей и чатов не больше 52 значащих бит, grammY отдаёт `number`;
 * - `number` сериализуется в JSON, `BigInt` — нет (`JSON.stringify` бросает).
 * [уточнить при подключении MAX] Если id MAX окажутся больше 2^53, перейти на строку вместе
 * с парсером `int8` в `packages/db`.
 */
export type ExternalId = number;

const DECIMAL_INTEGER = /^-?(?:0|[1-9]\d*)$/;

/**
 * Проверяет и приводит id к `ExternalId`: безопасное целое (|x| ≤ 2^53 − 1, влезает в `bigint`).
 * Строка — только каноническая десятичная запись. Иначе `RangeError`.
 */
export function toExternalId(value: number | bigint | string): ExternalId {
  let result: number;
  if (typeof value === 'number') {
    result = value;
  } else if (typeof value === 'bigint') {
    result = Number(value);
    if (BigInt(result) !== value) {
      throw new RangeError('external id больше Number.MAX_SAFE_INTEGER');
    }
  } else {
    if (!DECIMAL_INTEGER.test(value)) {
      throw new RangeError('external id должен быть целым числом в десятичной записи');
    }
    result = Number(value);
  }
  if (!Number.isSafeInteger(result)) {
    throw new RangeError('external id должен быть безопасным целым числом');
  }
  return result;
}

/**
 * Проверенная личность из launch-данных платформы: всё, что нужно для upsert
 * в `user_identities (platform, external_id)` (§9) и для `consents.launch_data_hash`.
 *
 * Поля профиля — `string | null`, а не необязательные: при upsert `null` явно затирает
 * значение (пользователь убрал username), а отсутствие поля так не читается.
 */
export interface PlatformIdentity {
  readonly platform: Platform;
  readonly externalId: ExternalId;
  readonly username: string | null;
  readonly firstName: string | null;
  readonly lastName: string | null;
  readonly languageCode: string | null;
  /** `null` — платформа не сообщает; Telegram сообщает всегда (нет флага = false). */
  readonly allowsWriteToPm: boolean | null;
  /** Момент, когда платформа подписала launch-данные. */
  readonly authDate: Date;
  /** sha256 (hex) сырых launch-данных — для `consents.launch_data_hash` (§8.3 п. 1, §9). */
  readonly launchDataHash: string;
}
