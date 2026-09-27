// Общее для источников курса (PLAN §8.5): форма котировки и даты.

/** Котировка источника в форме `fx_rates` (base = RUB, quote = KZT). */
export interface FxQuote {
  /** Дата курса по источнику (YYYY-MM-DD), а не дата запроса. */
  readonly date: string;
  /** ₸ за 1 ₽ без наценки: `kzt_markup_percent` применяет API при выдаче. */
  readonly kztPerRub: number;
}

/** Часовой пояс дат приложения (§19 п. 40); в нём же считается «сегодня» для запроса курса. */
export const FX_TIME_ZONE = 'Europe/Moscow';

const isoDateFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: FX_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Календарная дата момента `now` по Москве, YYYY-MM-DD. */
export function moscowDate(now: Date): string {
  return isoDateFormat.format(now);
}

/** YYYY-MM-DD → части для URL источников (`DD/MM/YYYY` у ЦБ, `DD.MM.YYYY` у Нацбанка). */
export function dateParts(isoDate: string): { year: string; month: string; day: string } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new RangeError(`ожидалась дата YYYY-MM-DD, получено «${isoDate}»`);
  const [, year = '', month = '', day = ''] = match;
  return { year, month, day };
}

/**
 * `DD.MM.YYYY` (так даты пишут и ЦБ, и Нацбанк) → YYYY-MM-DD. Несуществующая дата (31.02) —
 * `undefined`: такой ответ источника не принимаем.
 */
export function parseDottedDate(value: string): string | undefined {
  const match = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(value.trim());
  if (!match) return undefined;
  const [, day = '', month = '', year = ''] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (
    date.getUTCFullYear() !== Number(year) ||
    date.getUTCMonth() !== Number(month) - 1 ||
    date.getUTCDate() !== Number(day)
  ) {
    return undefined;
  }
  return `${year}-${month}-${day}`;
}

/** Курс хранится с 6 знаками (как `kztPerRubFromCbr` из @tema/domain). */
export function roundRate(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}
