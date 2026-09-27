import { kztPerRubFromCbr } from '@tema/domain';
import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';
import { type FetchFn, FxSourceError, fetchXml } from './http.ts';
import { dateParts, type FxQuote, parseDottedDate } from './quote.ts';

// ЦБ РФ, основной источник курса (PLAN §8.5): `XML_daily.asp`, кодировка windows-1251.
// Формат сверен с живым ответом 27.09.2026 (test/fixtures/fx/cbr-xml-daily-2026-09-26.xml):
//   <ValCurs Date="26.09.2026" name="Foreign Currency Market">
//     <Valute ID="R01335"><NumCode>398</NumCode><CharCode>KZT</CharCode><Nominal>100</Nominal>
//       <Name>Тенге</Name><Value>19,0865</Value><VunitRate>0,190865</VunitRate></Valute>
// Value — рубли за Nominal тенге с десятичной запятой: 100 / 19,0865 = 5,239305 ₸ за 1 ₽.
//
// Запрос с `date_req` = сегодня по Москве: ЦБ отвечает курсом, действующим на эту дату, а
// `ValCurs/@Date` — дата его установления (в выходные — субботняя). Без `date_req` вечером
// пришёл бы уже завтрашний курс.

export const CBR_DAILY_URL = 'https://www.cbr.ru/scripts/XML_daily.asp';

export function cbrDailyUrl(isoDate: string): string {
  const { year, month, day } = dateParts(isoDate);
  return `${CBR_DAILY_URL}?date_req=${day}/${month}/${year}`;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  // Значения — строками: «19,0865» с запятой и коды с ведущим нулём («036») не портятся.
  parseTagValue: false,
  parseAttributeValue: false,
  processEntities: false,
  isArray: (tagName) => tagName === 'Valute',
});

const cbrDailySchema = z.object({
  ValCurs: z.object({
    '@_Date': z.string(),
    // Пустой ValCurs (курсы на дату не установлены) — нет ни одного Valute.
    Valute: z
      .array(z.object({ CharCode: z.string(), Nominal: z.string(), Value: z.string() }))
      .default([]),
  }),
});

/** Курс KZT из ответа `XML_daily.asp`. Нет KZT, битые числа или дата — FxSourceError. */
export function parseCbrKzt(xml: string): FxQuote {
  const parsed = cbrDailySchema.safeParse(parseXml(xml));
  if (!parsed.success) throw new FxSourceError('ЦБ РФ: ответ не похож на XML_daily.asp');
  const { ValCurs } = parsed.data;
  const date = parseDottedDate(ValCurs['@_Date']);
  if (date === undefined)
    throw new FxSourceError(`ЦБ РФ: некорректная дата «${ValCurs['@_Date']}»`);
  const kzt = ValCurs.Valute.find((valute) => valute.CharCode.trim() === 'KZT');
  if (kzt === undefined) throw new FxSourceError(`ЦБ РФ: в курсах на ${date} нет KZT`);
  const nominal = Number(kzt.Nominal.trim());
  if (!Number.isInteger(nominal) || nominal <= 0) {
    throw new FxSourceError(`ЦБ РФ: некорректный Nominal «${kzt.Nominal}»`);
  }
  let kztPerRub: number;
  try {
    kztPerRub = kztPerRubFromCbr(kzt.Value, nominal);
  } catch (error) {
    throw new FxSourceError(`ЦБ РФ: некорректный Value «${kzt.Value}»`, { cause: error });
  }
  return { date, kztPerRub };
}

export async function fetchCbrKzt(options: {
  fetch: FetchFn;
  date: string;
  signal?: AbortSignal;
}): Promise<FxQuote> {
  const xml = await fetchXml(cbrDailyUrl(options.date), options);
  return parseCbrKzt(xml);
}

function parseXml(xml: string): unknown {
  try {
    return parser.parse(xml);
  } catch (error) {
    throw new FxSourceError('ЦБ РФ: ответ не разбирается как XML', { cause: error });
  }
}
