import { type AvatarsFetchJob, JOB_QUEUES } from '@tema/db';
import { createImgproxySigner } from '@tema/storage';
import { createS3Client } from '@tema/storage/s3';
import { createApiRootPool, createBotApiTransport } from '@tema/telegram';
import { Api } from 'grammy';
import type { PgBoss, Queue } from 'pg-boss';
import {
  type AvatarsFetchOutcome,
  runAvatarsFetch,
  type TelegramPhotos,
} from '../avatars/fetch.ts';
import { configureSharp } from '../images/pipeline.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `avatars.fetch` (PLAN §5.4 «Аватар», §10, этап 3.7): фото профиля Telegram → S3. Ставит bootstrap
 * в apps/api (фото ещё не проверяли или проверяли больше недели назад); логика — в
 * src/avatars/fetch.ts.
 */

/**
 * Настройки очереди — их наследует каждая задача: API ставит задачу без опций
 * (`pgBossAvatarJobs`). Повторы 1–15 минут переживают сбой ретранслятора и S3, минута на
 * попытку: два запроса к Bot API, скачивание до 5 МБ, sharp и прогрев пресета.
 */
export const AVATARS_FETCH_QUEUE_OPTIONS = {
  retryLimit: 4,
  retryDelay: 60,
  retryBackoff: true,
  retryDelayMax: 900,
  expireInSeconds: 60,
} as const satisfies Omit<Queue, 'name'>;

/** Таймаут запроса к Bot API, с: grammY по умолчанию ждёт 500 с. */
const API_TIMEOUT_S = 20;

/** Одно фото за раз: декодер sharp делит бюджет памяти с `images.process` (pipeline.ts). */
const WORK_OPTIONS = { batchSize: 1, localConcurrency: 1 } as const;

export interface AvatarsFetchRegistrationOptions {
  /** Для тестов: подмена Bot API (без сети). */
  telegram?: TelegramPhotos;
}

export async function registerAvatarsFetch(
  boss: PgBoss,
  deps: JobDeps,
  options: AvatarsFetchRegistrationOptions = {},
): Promise<void> {
  const queue = JOB_QUEUES.avatarsFetch;
  const logger = deps.logger.child({ queue });
  // createQueue не меняет уже созданную очередь — настройки применяет updateQueue при старте.
  await boss.createQueue(queue, AVATARS_FETCH_QUEUE_OPTIONS);
  await boss.updateQueue(queue, AVATARS_FETCH_QUEUE_OPTIONS);

  const { images, telegram: telegramConfig } = deps.config;
  if (images === undefined || (telegramConfig === undefined && options.telegram === undefined)) {
    // Задачи не теряются: ждут в очереди, пока worker не запустят с S3 и BOT_TOKEN.
    logger.warn(
      {
        reason: images === undefined ? deps.config.imagesDisabledReason : 'не задан BOT_TOKEN',
      },
      'avatars.fetch выключен — задачи ждут в очереди',
    );
    return;
  }
  configureSharp();

  let telegram = options.telegram;
  if (telegram === undefined && telegramConfig !== undefined) {
    // Пул корней без фоновых проверок: задачи редкие (раз в неделю на пользователя). Сетевая
    // ошибка запроса сама запускает проверку (`triggerCheck`), повтор задачи идёт через живой корень.
    const pool = createApiRootPool({
      roots: telegramConfig.apiRoots,
      token: telegramConfig.botToken,
      relaySecret: telegramConfig.relaySecret,
      onEvent: (event) => logger.info({ event }, 'avatars.fetch: корни Bot API'),
    });
    const transport = createBotApiTransport({
      token: telegramConfig.botToken,
      pool,
      relaySecret: telegramConfig.relaySecret,
      timeoutSeconds: API_TIMEOUT_S,
    });
    const api = new Api(telegramConfig.botToken, transport.clientOptions);
    telegram = {
      getUserProfilePhotos: (userId, other) => api.getUserProfilePhotos(userId, other),
      getFile: (fileId) => api.getFile(fileId),
      fetchFile: (filePath, init) => transport.fetchFile(filePath, init),
    };
  }
  if (telegram === undefined) return;

  const ctx = {
    db: deps.db,
    logger,
    s3: createS3Client(images.s3),
    telegram,
    warmup:
      images.warmup === undefined
        ? undefined
        : {
            signer: createImgproxySigner(images.warmup.imgproxy),
            imgcacheUrl: images.warmup.imgcacheUrl,
          },
  };

  await boss.work<AvatarsFetchJob, AvatarsFetchOutcome | null, typeof WORK_OPTIONS>(
    queue,
    WORK_OPTIONS,
    async ([job]) => {
      if (job === undefined) return null;
      return runAvatarsFetch(ctx, job.data, job.signal);
    },
  );
}
