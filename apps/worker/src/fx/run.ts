import type { Database, FxSource } from '@tema/db';
import type { Logger } from '../logger.ts';
import { fetchCbrKzt } from './cbr.ts';
import { type FetchFn, FxSourceError } from './http.ts';
import { fetchNbkRub } from './nbk.ts';
import { type FxQuote, moscowDate } from './quote.ts';

// Одно выполнение `fx.fetch` (PLAN §8.5, §10): курс ЦБ РФ, при его сбое — Нацбанк РК, запись
// в `fx_rates`. Ничего не удаляется: если оба источника недоступны, API продолжает отдавать
// последний известный курс (`loadFx` в apps/api), а задача падает и уходит на повтор.

type SourceFetcher = (options: {
  fetch: FetchFn;
  date: string;
  signal?: AbortSignal;
}) => Promise<FxQuote>;

const FETCHERS: Readonly<Record<FxSource, SourceFetcher>> = {
  cbr: fetchCbrKzt,
  nbk: fetchNbkRub,
};

/** Порядок источников: ЦБ РФ, фолбэк — Нацбанк РК (§8.5). */
export const FX_SOURCE_ORDER: readonly FxSource[] = ['cbr', 'nbk'];

export interface RunFxFetchOptions {
  db: Database;
  logger: Logger;
  /** По умолчанию глобальный fetch; в тестах — подмена. */
  fetch?: FetchFn;
  /** Текущее время: дата запроса («сегодня» по Москве) и `fetched_at`. */
  now?: () => Date;
  /** Отмена задачи pg-boss. */
  signal?: AbortSignal;
  /** Источники по порядку; по умолчанию {@link FX_SOURCE_ORDER}. */
  sources?: readonly FxSource[];
}

export interface FxFetchResult {
  readonly source: FxSource;
  /** Дата курса по источнику, YYYY-MM-DD. */
  readonly date: string;
  /** ₸ за 1 ₽ без наценки. */
  readonly rate: number;
}

export async function runFxFetch(options: RunFxFetchOptions): Promise<FxFetchResult> {
  const { db, logger, signal } = options;
  const fetchFn = options.fetch ?? fetch;
  const now = options.now?.() ?? new Date();
  const requestedDate = moscowDate(now);
  const failures: unknown[] = [];

  for (const source of options.sources ?? FX_SOURCE_ORDER) {
    let quote: FxQuote;
    try {
      quote = await FETCHERS[source]({ fetch: fetchFn, date: requestedDate, signal });
      // Источник не может знать курс на дату позже запрошенной: такой ответ не принимаем.
      if (quote.date > requestedDate) {
        throw new FxSourceError(`${source}: курс на ${quote.date} при запросе на ${requestedDate}`);
      }
    } catch (err) {
      // Задачу отменили (остановка worker, expireInSeconds) — фолбэк не пробуем.
      if (signal?.aborted) throw err;
      failures.push(err);
      logger.warn({ err, source, date: requestedDate }, 'fx.fetch: источник курса недоступен');
      continue;
    }

    // Ошибка записи — не повод идти в следующий источник: задача падает и повторяется.
    await saveQuote(db, source, quote, now);
    const result: FxFetchResult = { source, date: quote.date, rate: quote.kztPerRub };
    if (failures.length > 0) {
      logger.warn(result, 'fx.fetch: курс записан из фолбэка');
    } else {
      logger.info(result, 'fx.fetch: курс записан');
    }
    return result;
  }

  throw new AggregateError(
    failures,
    'fx.fetch: все источники курса недоступны, остаётся последний известный курс',
  );
}

/**
 * Upsert по `(base, quote, date, source)`: повтор в течение дня перезаписывает курс той же даты
 * и `fetched_at`, новая дата — новая строка. История не удаляется.
 */
async function saveQuote(
  db: Database,
  source: FxSource,
  quote: FxQuote,
  fetchedAt: Date,
): Promise<void> {
  await db
    .insertInto('fx_rates')
    .values({
      base: 'RUB',
      quote: 'KZT',
      date: quote.date,
      source,
      rate: quote.kztPerRub,
      fetched_at: fetchedAt,
    })
    .onConflict((oc) =>
      oc.columns(['base', 'quote', 'date', 'source']).doUpdateSet((eb) => ({
        rate: eb.ref('excluded.rate'),
        fetched_at: eb.ref('excluded.fetched_at'),
      })),
    )
    .execute();
}
