import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

// Дефолты совпадают с infra/compose.yaml и .env.example, чтобы скрипты пакета и тесты
// работали без .env. В production дефолтов нет: забытая переменная не должна молча
// направить процесс в localhost.

export const DEFAULT_DATABASE_URL = 'postgres://tema:tema@localhost:5432/tema';
export const DEFAULT_TEST_DATABASE_URL = 'postgres://tema:tema@localhost:5432/tema_test';

type Env = Readonly<Record<string, string | undefined>>;

export function databaseUrlFromEnv(env: Env = process.env): string {
  if (env.DATABASE_URL) return env.DATABASE_URL;
  if (env.NODE_ENV === 'production') throw new Error('DATABASE_URL is required in production');
  return DEFAULT_DATABASE_URL;
}

/** Сервер для одноразовых тестовых БД (см. `@tema/db/testing`). */
export function testDatabaseUrlFromEnv(env: Env = process.env): string {
  return env.TEST_DATABASE_URL || DEFAULT_TEST_DATABASE_URL;
}

/** Аналог `node --env-file-if-exists`: уже заданные переменные окружения не перезаписываются. */
export function loadEnvFileIfExists(path: string): void {
  try {
    process.loadEnvFile(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}

/** Переменные интеграционных тестов, которые можно задать в корневом .env (см. .env.example). */
export const TEST_ENV_KEYS = ['TEST_DATABASE_URL', 'TEST_VALKEY_URL'] as const;

/**
 * Для `test.env` в vitest.config: Vitest сам .env не читает. Берём из файла только
 * {@link TEST_ENV_KEYS}, и только если их нет в окружении процесса (окружение важнее файла,
 * как у `--env-file-if-exists`; в CI значения приходят из env job). Остальные переменные .env
 * (DATABASE_URL, BOT_TOKEN, NODE_ENV…) в тесты намеренно не попадают: тесты не должны
 * зависеть от локальных настроек приложений. Нет файла — пустой объект.
 */
export function testEnvFromFile(
  path: string | URL,
  env: Env = process.env,
): Record<string, string> {
  let content: string;
  try {
    content = readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    throw error;
  }
  const fromFile = parseEnv(content);
  const result: Record<string, string> = {};
  for (const key of TEST_ENV_KEYS) {
    const value = fromFile[key];
    if (value && !env[key]) result[key] = value;
  }
  return result;
}
