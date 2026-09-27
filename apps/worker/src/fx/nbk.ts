import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';
import { type FetchFn, FxSourceError, fetchXml } from './http.ts';
import { dateParts, type FxQuote, parseDottedDate, roundRate } from './quote.ts';

// Нацбанк РК, фолбэк курса (PLAN §8.5): официальные курсы в XML, UTF-8.
// Формат сверен с живым ответом 27.09.2026 (test/fixtures/fx/nbk-get-rates-2026-09-26.xml):
//   <rates><date>26.09.2026</date>
//     <item><fullname>РОССИЙСКИЙ РУБЛЬ</fullname><title>RUB</title>
//       <description>5.24</description><quant>1</quant>…</item>
// description — тенге за quant единиц валюты с десятичной точкой, то есть сразу ₸ за 1 ₽.
//
// Особенности, найденные на живом сервисе:
// - без `fdate` сервис отвечает JSON-ошибкой, дата обязательна;
// - на будущую дату отдаёт последний установленный курс, подписанный запрошенной датой.
// Поэтому запрашиваем «сегодня» по Москве — ту же дату, что у ЦБ.

export const NBK_RATES_URL = 'https://nationalbank.kz/rss/get_rates.cfm';

export function nbkRatesUrl(isoDate: string): string {
  const { year, month, day } = dateParts(isoDate);
  return `${NBK_RATES_URL}?fdate=${day}.${month}.${year}`;
}

const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false,
  processEntities: false,
  isArray: (tagName) => tagName === 'item',
});

const nbkRatesSchema = z.object({
  rates: z.object({
    date: z.string(),
    item: z
      .array(z.object({ title: z.string(), description: z.string(), quant: z.string() }))
      .default([]),
  }),
});

/** Курс ₸ за 1 ₽ из ответа Нацбанка. Нет RUB, битые числа или дата — FxSourceError. */
export function parseNbkRub(xml: string): FxQuote {
  let raw: unknown;
  try {
    raw = parser.parse(xml);
  } catch (error) {
    throw new FxSourceError('Нацбанк РК: ответ не разбирается как XML', { cause: error });
  }
  const parsed = nbkRatesSchema.safeParse(raw);
  if (!parsed.success) throw new FxSourceError('Нацбанк РК: ответ не похож на get_rates');
  const { rates } = parsed.data;
  const date = parseDottedDate(rates.date);
  if (date === undefined) throw new FxSourceError(`Нацбанк РК: некорректная дата «${rates.date}»`);
  const rub = rates.item.find((item) => item.title.trim() === 'RUB');
  if (rub === undefined) throw new FxSourceError(`Нацбанк РК: в курсах на ${date} нет RUB`);
  const quant = Number(rub.quant.trim());
  const value = Number(rub.description.trim().replace(',', '.'));
  if (!Number.isInteger(quant) || quant <= 0) {
    throw new FxSourceError(`Нацбанк РК: некорректный quant «${rub.quant}»`);
  }
  if (!Number.isFinite(value) || value <= 0) {
    throw new FxSourceError(`Нацбанк РК: некорректный курс «${rub.description}»`);
  }
  return { date, kztPerRub: roundRate(value / quant) };
}

export async function fetchNbkRub(options: {
  fetch: FetchFn;
  date: string;
  signal?: AbortSignal;
}): Promise<FxQuote> {
  const xml = await fetchXml(nbkRatesUrl(options.date), options);
  return parseNbkRub(xml);
}
