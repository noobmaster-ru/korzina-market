import { type ImagesProcessJob, JOB_QUEUES } from '@tema/db';
import { createImgproxySigner } from '@tema/storage';
import { createS3Client } from '@tema/storage/s3';
import type { JobWithMetadata, PgBoss, Queue } from 'pg-boss';
import { configureSharp } from '../images/pipeline.ts';
import {
  failDeadImagesJob,
  type ImagesJob,
  type ImagesProcessContext,
  type ImagesProcessOutcome,
  type JobAttempt,
  runImagesProcess,
} from '../images/process-job.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `images.process` (PLAN §10, этап 1.2): загрузка админки → sharp (EXIF, ≤ 2048 px) → ключ по
 * sha256 → S3 → ThumbHash → запись в БД → прогрев пресетов в imgcache. Логика — в
 * src/images/process-job.ts, данные задачи — `ImagesProcessJob` из @tema/db (фото товара,
 * аватар поставщика, картинки категории и плитки, прогрев `hot`). Ставит задачу CatalogWriter
 * в apps/api — в той же транзакции, что и правку каталога.
 */

/**
 * Очередь недоставленных: сюда pg-boss копирует задачу images.process, когда повторы исчерпаны
 * (в том числе если процесс умер посреди последней попытки). Обработчик дочищает цель, чтобы
 * фото не висело в pending. Имя — не в `JOB_QUEUES` @tema/db: API её не использует.
 */
export const IMAGES_PROCESS_DEAD_QUEUE = 'images.process.dead';

/**
 * Настройки очереди — их наследует каждая задача: API ставит задачу без опций
 * (`pgBossCatalogJobs`). Повторы с экспонентой от 15 с до 10 мин: переживают короткий сбой S3.
 * 10 минут на попытку: скачивание, sharp и прогрев до 12 URL по 45 с при параллельности 2.
 * Heartbeat 30 с: задачу процесса, который умер посреди обработки (OOM-kill), pg-boss снимает
 * через полминуты, а не через `expireInSeconds`; следующая попытка по этому признаку не
 * декодирует файл снова (`JobAttempt.previousAttemptDied`).
 */
export const IMAGES_PROCESS_QUEUE_OPTIONS = {
  retryLimit: 5,
  retryDelay: 15,
  retryBackoff: true,
  retryDelayMax: 600,
  expireInSeconds: 600,
  heartbeatSeconds: 30,
  deadLetter: IMAGES_PROCESS_DEAD_QUEUE,
} as const satisfies Omit<Queue, 'name'>;

/** Дочистка — одно обновление строки в БД: несколько коротких повторов на сбой БД. */
const DEAD_QUEUE_OPTIONS = {
  retryLimit: 5,
  retryDelay: 30,
  retryBackoff: true,
  expireInSeconds: 60,
} as const satisfies Omit<Queue, 'name'>;

/**
 * Одна картинка за раз на процесс: бюджет памяти декодера (`decodeBudget` в pipeline.ts)
 * рассчитан на одно декодирование, а у worker на staging всего 256 МБ
 * (infra/deploy/staging.env). Загрузки модераторов очередь разбирает за секунды.
 */
export const IMAGES_PROCESS_CONCURRENCY = 1;

/**
 * Метаданные задачи нужны, чтобы узнать последнюю попытку и итог прошлой.
 *
 * `burstWhenReadyExceeds: 1` — пока в очереди ждут хотя бы две задачи, следующая берётся сразу
 * после предыдущей, без паузы опроса (2 с по умолчанию). Иначе импорт каталога шёл бы по фото в
 * 2 с при ~1 с работы: 17 тыс. фото — 9,5 ч вместо ~5 (staging, 30.09.2026). Число ждущих задач
 * pg-boss берёт из статистики очереди (её обновляет супервизор раз в минуту); пустая выборка
 * возвращает обычный опрос, так что пустая очередь не опрашивается впустую. Меньше 1 pg-boss
 * не принимает.
 */
const WORK_OPTIONS = {
  includeMetadata: true,
  batchSize: 1,
  localConcurrency: IMAGES_PROCESS_CONCURRENCY,
  burstWhenReadyExceeds: 1,
} as const;

/** `output`, с которым pg-boss 12 снимает задачу без heartbeat (plans.js failJobsByHeartbeat). */
const HEARTBEAT_TIMEOUT_MESSAGE = 'job heartbeat timeout';

/** Задачу сняли без heartbeat: процесс, который её выполнял, умер или повис. */
export function diedWithoutHeartbeat(output: unknown): boolean {
  if (typeof output !== 'object' || output === null || !('value' in output)) return false;
  const { value } = output;
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    value.message === HEARTBEAT_TIMEOUT_MESSAGE
  );
}

/** Попытка по метаданным pg-boss: `output` повтора — итог прошлой попытки. */
export function attemptOf(
  job: Pick<JobWithMetadata, 'retryCount' | 'retryLimit' | 'output' | 'signal'>,
): JobAttempt {
  return {
    lastAttempt: job.retryCount >= job.retryLimit,
    previousAttemptDied: job.retryCount > 0 && diedWithoutHeartbeat(job.output),
    signal: job.signal,
  };
}

export async function registerImagesProcess(boss: PgBoss, deps: JobDeps): Promise<void> {
  const queue = JOB_QUEUES.imagesProcess;
  const logger = deps.logger.child({ queue });
  // Очередь недоставленных — раньше основной: pg-boss проверяет, что она существует.
  // createQueue не меняет уже созданную очередь (её мог создать прошлый релиз) —
  // настройки применяет updateQueue при каждом старте.
  await boss.createQueue(IMAGES_PROCESS_DEAD_QUEUE, DEAD_QUEUE_OPTIONS);
  await boss.updateQueue(IMAGES_PROCESS_DEAD_QUEUE, DEAD_QUEUE_OPTIONS);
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
  configureSharp();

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
      // Каждая задача, которую ставит API (`ImagesProcessJob`), известна worker.
      return runImagesProcess(ctx, job.data satisfies ImagesJob, attemptOf(job));
    },
  );

  const deadCtx = { ...ctx, logger: deps.logger.child({ queue: IMAGES_PROCESS_DEAD_QUEUE }) };
  await boss.work<ImagesProcessJob, ImagesProcessOutcome | null, typeof WORK_OPTIONS>(
    IMAGES_PROCESS_DEAD_QUEUE,
    WORK_OPTIONS,
    async ([job]) => {
      if (job === undefined) return null;
      return failDeadImagesJob(deadCtx, job.data, diedWithoutHeartbeat(job.output));
    },
  );
}
