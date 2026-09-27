import { type ImagesProcessJob, JOB_QUEUES } from '@tema/db';
import { createImgproxySigner } from '@tema/storage';
import { createS3Client } from '@tema/storage/s3';
import type { PgBoss, Queue } from 'pg-boss';
import sharp from 'sharp';
import {
  type ImagesProcessContext,
  type ImagesProcessOutcome,
  runImagesProcess,
} from '../images/process-job.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `images.process` (PLAN §10, этап 1.2): загрузка админки → sharp (EXIF, ≤ 2048 px) → ключ по
 * sha256 → S3 → ThumbHash → запись в БД → прогрев пресетов в imgcache. Логика — в
 * src/images/process-job.ts, данные задачи — `ImagesProcessJob` из @tema/db (фото товара,
 * аватар поставщика, картинки категории и плитки). Ставит задачу CatalogWriter в apps/api —
 * в той же транзакции, что и правку каталога.
 */

/**
 * Настройки очереди — их наследует каждая задача: API ставит задачу без опций
 * (`pgBossCatalogJobs`). Повторы с экспонентой от 15 с до 10 мин: переживают короткий сбой S3.
 * 10 минут на попытку: скачивание, sharp и прогрев до 12 URL по 45 с при параллельности 2.
 */
export const IMAGES_PROCESS_QUEUE_OPTIONS = {
  retryLimit: 5,
  retryDelay: 15,
  retryBackoff: true,
  retryDelayMax: 600,
  expireInSeconds: 600,
} as const satisfies Omit<Queue, 'name'>;

/**
 * Одна картинка за раз на процесс: декодирование большого фото — сотни МБ памяти, а у worker
 * на staging 256 МБ (infra/deploy/staging.env). Очередь при этом разбирается за секунды.
 */
export const IMAGES_PROCESS_CONCURRENCY = 1;

/** Метаданные задачи нужны, чтобы узнать последнюю попытку (`retryCount >= retryLimit`). */
const WORK_OPTIONS = {
  includeMetadata: true,
  batchSize: 1,
  localConcurrency: IMAGES_PROCESS_CONCURRENCY,
} as const;

export async function registerImagesProcess(boss: PgBoss, deps: JobDeps): Promise<void> {
  const queue = JOB_QUEUES.imagesProcess;
  const logger = deps.logger.child({ queue });
  // createQueue не меняет уже созданную очередь (её мог создать прошлый релиз) —
  // настройки повторов применяет updateQueue при каждом старте.
  await boss.createQueue(queue, IMAGES_PROCESS_QUEUE_OPTIONS);
  await boss.updateQueue(queue, IMAGES_PROCESS_QUEUE_OPTIONS);

  const images = deps.config.images;
  if (images === undefined) {
    // Задачи не теряются: ждут в очереди (retentionSeconds — 14 дней), пока worker не
    // запустят с S3. Пустой обработчик не ставим — он бы «выполнил» их вхолостую.
    logger.warn(
      { reason: deps.config.imagesDisabledReason },
      'images.process выключен: S3 не настроен — задачи ждут в очереди',
    );
    return;
  }
  if (images.warmup === undefined) {
    logger.warn('images.process: IMGCACHE_URL не задан — пресеты не прогреваются');
  }
  // Кэш операций libvips (по умолчанию до 50 МБ) бесполезен для разовых картинок, а память
  // контейнера worker ограничена.
  sharp.cache(false);

  const ctx: ImagesProcessContext = {
    db: deps.db,
    logger,
    s3: createS3Client(images.s3),
    warmup:
      images.warmup === undefined
        ? undefined
        : {
            signer: createImgproxySigner(images.warmup.imgproxy),
            imgcacheUrl: images.warmup.imgcacheUrl,
          },
  };

  await boss.work<ImagesProcessJob, ImagesProcessOutcome | null, typeof WORK_OPTIONS>(
    queue,
    WORK_OPTIONS,
    async ([job]) => {
      if (job === undefined) return null;
      return runImagesProcess(ctx, job.data, {
        lastAttempt: job.retryCount >= job.retryLimit,
        signal: job.signal,
      });
    },
  );
}
