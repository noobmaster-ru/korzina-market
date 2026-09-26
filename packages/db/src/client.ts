import { Kysely, type LogConfig, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { DB } from './generated/db.ts';

export type Database = Kysely<DB>;

export interface CreateDbOptions {
  connectionString: string;
  /** Размер пула на процесс. Нагрузка ≈20 RPS (§14), 10 соединений с запасом. */
  maxConnections?: number;
  /** Имя в pg_stat_activity: `tema-api`, `tema-worker`… */
  applicationName?: string;
  /** statement_timeout сессии, мс. По умолчанию — настройка сервера. */
  statementTimeoutMs?: number;
  /** Логирование запросов Kysely (например, в pino). */
  log?: LogConfig;
  /**
   * Ошибка простаивающего соединения (рестарт PostgreSQL, обрыв сети). Без обработчика
   * `pg.Pool` роняет процесс; сам пул переподключится при следующем запросе.
   */
  onPoolError?: (error: Error) => void;
}

const INT8_OID = 20;
const DATE_OID = 1082;

// bigint (деньги в копейках, Telegram id — §9) читаем как number: оба значения
// гарантированно < 2^53. Если придёт больше — падаем, а не теряем точность молча.
function parseInt8(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new RangeError(`int8 value ${value} exceeds Number.MAX_SAFE_INTEGER`);
  }
  return parsed;
}

// date читаем строкой 'YYYY-MM-DD': по умолчанию pg делает из неё Date в локальной
// полночи процесса, и дата «съезжает» при TZ ≠ UTC. numeric остаётся строкой (курсы, §8.5).
// Массивы int8/date не переопределены — такие колонки пока не используются.
const typeParsers: pg.CustomTypesConfig = {
  getTypeParser: ((oid: number, format?: 'text' | 'binary') => {
    if (format !== 'binary') {
      if (oid === INT8_OID) return parseInt8;
      if (oid === DATE_OID) return (value: string) => value;
    }
    return pg.types.getTypeParser(oid, format);
  }) as pg.CustomTypesConfig['getTypeParser'],
};

function logPoolError(error: Error): void {
  console.error('[@tema/db] idle client error:', error);
}

/**
 * Kysely поверх `pg.Pool`. Закрытие — `await db.destroy()` (или `await using`):
 * дожидается возврата соединений и закрывает пул.
 */
export function createDb(options: CreateDbOptions): Database {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.maxConnections ?? 10,
    idleTimeoutMillis: 30_000,
    // Недоступная БД — быстрая ошибка вместо зависшего запроса.
    connectionTimeoutMillis: 5_000,
    application_name: options.applicationName ?? 'tema',
    statement_timeout: options.statementTimeoutMs,
    types: typeParsers,
  });
  pool.on('error', options.onPoolError ?? logPoolError);

  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }), log: options.log });
}
