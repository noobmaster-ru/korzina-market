import { writeFile } from 'node:fs/promises';
import type { Logger } from './logger.ts';

// Пульс для Docker HEALTHCHECK образа (infra/docker/Dockerfile, §13.3). Контракт общий для
// bot и worker:
// - путь задаёт HEALTH_FILE (в образе /tmp/tema-health); не задан — ничего не пишем (dev);
// - пока приложение здорово, файл перезаписывается каждые 15 с;
// - Docker считает контейнер больным, если mtime старше 60 с; при остановке файл не обновляется.
// Здесь «здорово» — runner grammY запущен и не остановлен/не упал. Отсутствие живого
// ретранслятора — не повод перестать писать (и на старте, и потом): runner сам повторяет
// getMe/getUpdates, рестарт контейнера не поможет, а недоступность корней видна алертом пула
// (§13.4; app.ts, startBot).
//
// Код — копия apps/worker/src/health-file.ts, отличаются только комментарии; совпадение кода
// проверяет test/health-file.test.ts обоих приложений. Почему копия, а не общий пакет (§16):
// пакета, который уже импортируют и bot (telegram, platform), и worker (db, domain), нет;
// domain — доменная логика без инфраструктуры (§4.1, §16), config — только tsconfig и biome.
// Новая workspace-зависимость ради небольшого модуля не окупается.

/** Период обновления файла, мс. Порог свежести в HEALTHCHECK — 60 с, то есть 4 пропуска. */
export const HEALTH_FILE_INTERVAL_MS = 15_000;

export interface HealthFileOptions {
  /** Путь из HEALTH_FILE; `undefined` — пульс выключен. */
  readonly path: string | undefined;
  /** Проверка перед каждой записью: false — файл не обновляется и устаревает. */
  readonly isHealthy: () => boolean;
  readonly logger: Logger;
  /** Для тестов: период вместо {@link HEALTH_FILE_INTERVAL_MS}. */
  readonly intervalMs?: number;
}

export interface HealthFile {
  /** Прекращает обновление файла и дожидается записи, начатой до остановки. Идемпотентен. */
  stop(): Promise<void>;
  /** Внеочередное обновление (первое делается сразу при старте). */
  beat(): Promise<void>;
}

export function startHealthFile(options: HealthFileOptions): HealthFile {
  const { path, isHealthy, logger } = options;
  if (path === undefined) {
    return { stop: async () => {}, beat: async () => {} };
  }

  let stopped = false;
  let failing = false;
  let inFlight: Promise<void> = Promise.resolve();
  const write = async (): Promise<void> => {
    if (stopped) {
      return;
    }
    try {
      await writeFile(path, `${new Date().toISOString()}\n`);
      if (failing) {
        failing = false;
        logger.info({ path }, 'health: файл снова обновляется');
      }
    } catch (err) {
      // Одна запись на серию: иначе каждые 15 с одно и то же. Контейнер станет unhealthy — так и надо.
      if (!failing) {
        failing = true;
        logger.error({ err, path }, 'health: не удалось обновить файл healthcheck');
      }
    }
  };

  const beat = (): Promise<void> => {
    if (stopped || !isHealthy()) {
      return inFlight;
    }
    // Записи идут строго по очереди: stop() дожидается последней, после него файл не меняется.
    inFlight = inFlight.then(write);
    return inFlight;
  };

  void beat();
  const timer = setInterval(() => void beat(), options.intervalMs ?? HEALTH_FILE_INTERVAL_MS);
  // Таймер не держит процесс: выход определяют runner и сигналы.
  timer.unref();

  return {
    async stop() {
      stopped = true;
      clearInterval(timer);
      await inFlight;
    },
    beat,
  };
}
