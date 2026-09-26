import { z } from 'zod';

export const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

// `KEY=` в .env даёт пустую строку — считаем её отсутствием значения (как в api и bot).
const emptyAsUndefined = (value: unknown): unknown => (value === '' ? undefined : value);

const envSchema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  LOG_LEVEL: z.preprocess(emptyAsUndefined, z.enum(LOG_LEVELS).default('info')),
  // Файл-пульс для Docker HEALTHCHECK (в образе /tmp/tema-health); в dev не задан.
  HEALTH_FILE: z.preprocess(emptyAsUndefined, z.string().optional()),
});

export interface WorkerConfig {
  databaseUrl: string;
  logLevel: LogLevel;
  /** Куда писать пульс healthcheck (см. health-file.ts); `undefined` — не писать. */
  healthFile: string | undefined;
}

/**
 * Читает и валидирует окружение worker. В тексте ошибки только пути и причины,
 * без значений: DATABASE_URL содержит пароль.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Некорректное окружение apps/worker:\n${z.prettifyError(parsed.error)}`);
  }
  return {
    databaseUrl: parsed.data.DATABASE_URL,
    logLevel: parsed.data.LOG_LEVEL,
    healthFile: parsed.data.HEALTH_FILE,
  };
}
