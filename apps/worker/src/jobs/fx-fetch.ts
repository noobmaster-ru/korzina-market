import { type FxFetchJob, JOB_QUEUES } from '@tema/db';
import type { PgBoss, SendOptions } from 'pg-boss';
import type { FetchFn } from '../fx/http.ts';
import { type FxFetchResult, runFxFetch } from '../fx/run.ts';
import type { JobDeps } from '../jobs.ts';

/**
 * `fx.fetch` (PLAN §8.5, §10, этап 1.5): раз в час курс KZT — ЦБ РФ `XML_daily.asp` (KZT,
 * `Nominal=100`, `kztPerRubFromCbr` из @tema/domain), фолбэк — Нацбанк РК (src/fx/). Запись в
 * `fx_rates` (₸ за 1 ₽ без наценки; наценку применяет API при выдаче). При сбое остаётся
 * последний курс: ничего не удаляется, задача падает и повторяется.
 */

/** Каждый час в :00 UTC (§10). В 21:00 UTC (полночь по Москве) приходит курс нового дня. */
export const FX_FETCH_CRON = '0 * * * *';

/**
 * Параметры задач (и по расписанию, и стартовой). Очередь создаётся без опций: `createQueue`
 * не меняет уже созданную очередь, а опции задачи применяются при каждом `schedule`.
 * Повторы — 1, 2, 4 минуты: короткий сбой источника закрывается до следующего часа.
 * Задача ограничена двумя запросами по 15 с (src/fx/http.ts) и записью в БД.
 */
export const FX_FETCH_JOB_OPTIONS = {
  retryLimit: 3,
  retryDelay: 60,
  retryBackoff: true,
  retryDelayMax: 600,
  expireInSeconds: 120,
} as const satisfies SendOptions;

/** Курс свежее часа — внеочередной запрос при старте не нужен. */
const STARTUP_STALE_AFTER_MS = 60 * 60 * 1000;

export interface FxFetchRegistrationOptions {
  /** Для тестов: подмена fetch и часов. */
  fetch?: FetchFn;
  now?: () => Date;
}

export async function registerFxFetch(
  boss: PgBoss,
  deps: Pick<JobDeps, 'db' | 'logger'>,
  options: FxFetchRegistrationOptions = {},
): Promise<void> {
  const queue = JOB_QUEUES.fxFetch;
  const now = options.now ?? (() => new Date());
  const logger = deps.logger.child({ queue });

  await boss.createQueue(queue);
  await boss.work<FxFetchJob, FxFetchResult>(queue, async ([job]) =>
    runFxFetch({ db: deps.db, logger, fetch: options.fetch, now, signal: job?.signal }),
  );
  // Upsert по (name, key): повторный старт обновляет расписание, а не дублирует его.
  // missed: 'once' — после простоя worker одна задача вместо пропущенных часов.
  await boss.schedule(
    queue,
    FX_FETCH_CRON,
    {},
    { tz: 'UTC', missed: 'once', ...FX_FETCH_JOB_OPTIONS },
  );

  // Первый запуск (или простой дольше часа): без внеочередной задачи курс появился бы только
  // в начале следующего часа, а до тех пор bootstrap отдаёт fx = null.
  if (await isRateStale(deps, now())) {
    await boss.sendThrottled(queue, {}, FX_FETCH_JOB_OPTIONS, 60 * 60, 'startup');
  }
}

async function isRateStale(deps: Pick<JobDeps, 'db' | 'logger'>, now: Date): Promise<boolean> {
  try {
    const row = await deps.db
      .selectFrom('fx_rates')
      .select((eb) => eb.fn.max('fetched_at').$castTo<Date | null>().as('fetched_at'))
      .where('base', '=', 'RUB')
      .where('quote', '=', 'KZT')
      .executeTakeFirst();
    const fetchedAt = row?.fetched_at ?? null;
    return fetchedAt === null || now.getTime() - fetchedAt.getTime() >= STARTUP_STALE_AFTER_MS;
  } catch (err) {
    // Расписание уже есть — курс придёт в начале часа; старт worker из-за этого не роняем.
    deps.logger.warn({ err }, 'fx.fetch: не удалось проверить свежесть курса при старте');
    return false;
  }
}
