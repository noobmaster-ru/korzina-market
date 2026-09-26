import pino from 'pino';
import type { LogLevel } from './config.ts';

export type Logger = pino.Logger;

// JSON в stdout: дальше логи собирает Loki (PLAN §13.4).
export function createLogger(level: LogLevel): Logger {
  return pino({ name: 'worker', level });
}
