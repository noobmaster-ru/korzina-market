import { readFileSync } from 'node:fs';
import type { Database } from '@tema/db';
import { createTestDatabase, type TestDatabase } from '@tema/db/testing';
import { sql } from 'kysely';
import pino from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CBR_DAILY_URL, cbrDailyUrl, parseCbrKzt } from '../src/fx/cbr.ts';
import { decodeXml, type FetchFn, FxSourceError, fetchXml } from '../src/fx/http.ts';
import { NBK_RATES_URL, nbkRatesUrl, parseNbkRub } from '../src/fx/nbk.ts';
import { moscowDate, parseDottedDate } from '../src/fx/quote.ts';
import { runFxFetch } from '../src/fx/run.ts';

// fx.fetch (PLAN §8.5, этап 1.5) без внешней сети: fetch подменён, ответы — живые образцы ЦБ РФ
// и Нацбанка РК от 27.09.2026 (test/fixtures/fx/), курс пишется в одноразовую БД.

const fixture = (name: string) => readFileSync(new URL(`fixtures/fx/${name}`, import.meta.url));
const CBR_BYTES = fixture('cbr-xml-daily-2026-09-26.xml');
const NBK_BYTES = fixture('nbk-get-rates-2026-09-26.xml');
const CBR_CONTENT_TYPE = 'application/xml; charset=windows-1251';
const NBK_CONTENT_TYPE = 'text/xml; charset=UTF-8';

/** 27.09.2026 00:30 по Москве: «сегодня» для запроса — 27.09, у ЦБ и Нацбанка курс от 26.09. */
const NOW = new Date('2026-09-26T21:30:00Z');
/** 100 / 19,0865 (KZT, Nominal = 100 в образце ЦБ). */
const CBR_RATE = 5.239305;

const logger = pino({ level: 'silent' });

function xmlResponse(body: Uint8Array | string, contentType: string, status = 200): Response {
  return new Response(typeof body === 'string' ? body : new Uint8Array(body), {
    status,
    headers: { 'content-type': contentType },
  });
}

type Route = (url: URL) => Response | Promise<Response>;

/** Подмена fetch: ответ по хосту, все запрошенные URL — в `calls`. */
function fakeFetch(routes: { cbr?: Route; nbk?: Route }) {
  const calls: string[] = [];
  const fn: FetchFn = async (input) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    calls.push(url.toString());
    const route = url.host === 'www.cbr.ru' ? routes.cbr : routes.nbk;
    if (route === undefined) throw new TypeError(`fetch failed: ${url.host}`);
    return route(url);
  };
  return { fn, calls };
}

const cbrOk: Route = () => xmlResponse(CBR_BYTES, CBR_CONTENT_TYPE);
const nbkOk: Route = () => xmlResponse(NBK_BYTES, NBK_CONTENT_TYPE);
const down: Route = () => xmlResponse('<html>503</html>', 'text/html', 503);

function cbrXml(valutes: string, date = '26.09.2026'): string {
  return `<?xml version="1.0" encoding="windows-1251"?><ValCurs Date="${date}" name="Foreign Currency Market">${valutes}</ValCurs>`;
}
const kztValute = (value: string, nominal = '100') =>
  `<Valute ID="R01335"><NumCode>398</NumCode><CharCode>KZT</CharCode><Nominal>${nominal}</Nominal><Name>Тенге</Name><Value>${value}</Value><VunitRate>0,19</VunitRate></Valute>`;

function nbkXml(items: string, date = '26.09.2026'): string {
  return `<?xml version="1.0" encoding="utf-8"?><rates><title>Official exchange rates</title><date>${date}</date>${items}</rates>`;
}
const rubItem = (description: string, quant = '1') =>
  `<item><fullname>РОССИЙСКИЙ РУБЛЬ</fullname><title>RUB</title><description>${description}</description><quant>${quant}</quant><index>UP</index><change>+0.05</change></item>`;

describe('ЦБ РФ: XML_daily.asp', () => {
  it('живой образец: windows-1251, KZT с Nominal = 100 → ₸ за 1 ₽', () => {
    const xml = decodeXml(CBR_BYTES, CBR_CONTENT_TYPE);
    expect(xml).toContain('<Name>Тенге</Name>');
    expect(parseCbrKzt(xml)).toEqual({ date: '2026-09-26', kztPerRub: CBR_RATE });
  });

  it('без charset в Content-Type кодировка берётся из XML-декларации', () => {
    expect(decodeXml(CBR_BYTES, 'application/xml')).toContain('Тенге');
    expect(decodeXml(CBR_BYTES, null)).toContain('Тенге');
  });

  it('URL с date_req = DD/MM/YYYY', () => {
    expect(cbrDailyUrl('2026-09-27')).toBe(`${CBR_DAILY_URL}?date_req=27/09/2026`);
  });

  it('отклоняет ответ без KZT, с битыми числами, датой или не XML_daily', () => {
    expect(() => parseCbrKzt(cbrXml(''))).toThrow(/нет KZT/);
    expect(() => parseCbrKzt(cbrXml(kztValute('abc')))).toThrow(/Value/);
    expect(() => parseCbrKzt(cbrXml(kztValute('0,0')))).toThrow(/Value/);
    expect(() => parseCbrKzt(cbrXml(kztValute('19,0865', '0')))).toThrow(/Nominal/);
    expect(() => parseCbrKzt(cbrXml(kztValute('19,0865'), '31.02.2026'))).toThrow(/дата/);
    expect(() => parseCbrKzt('<html><body>DDoS-Guard</body></html>')).toThrow(FxSourceError);
    expect(() => parseCbrKzt('')).toThrow(FxSourceError);
  });

  it('Nominal учитывается: 1 тенге = 0,190865 ₽ даёт тот же курс', () => {
    expect(parseCbrKzt(cbrXml(kztValute('0,190865', '1'))).kztPerRub).toBe(CBR_RATE);
  });
});

describe('Нацбанк РК: get_rates.cfm', () => {
  it('живой образец: UTF-8, RUB с quant = 1', () => {
    const xml = decodeXml(NBK_BYTES, NBK_CONTENT_TYPE);
    expect(parseNbkRub(xml)).toEqual({ date: '2026-09-26', kztPerRub: 5.24 });
  });

  it('URL с fdate = DD.MM.YYYY', () => {
    expect(nbkRatesUrl('2026-09-27')).toBe(`${NBK_RATES_URL}?fdate=27.09.2026`);
  });

  it('курс делится на quant', () => {
    expect(parseNbkRub(nbkXml(rubItem('52.4', '10'))).kztPerRub).toBe(5.24);
  });

  it('отклоняет ответ без RUB, с битыми числами или JSON-ошибку сервиса', () => {
    expect(() => parseNbkRub(nbkXml(''))).toThrow(/нет RUB/);
    expect(() =>
      parseNbkRub(nbkXml(rubItem('5.24').replace('<title>RUB</title>', '<title>USD</title>'))),
    ).toThrow(/нет RUB/);
    expect(() => parseNbkRub(nbkXml(rubItem('-1')))).toThrow(/курс/);
    expect(() => parseNbkRub(nbkXml(rubItem('5.24', '0')))).toThrow(/quant/);
    expect(() =>
      parseNbkRub('{"code":500,"message":"Invalid format date. Correct format is: 27.09.2026"}'),
    ).toThrow(FxSourceError);
  });
});

describe('даты', () => {
  it('«сегодня» считается по Москве (§19 п. 40)', () => {
    expect(moscowDate(new Date('2026-09-26T20:59:59Z'))).toBe('2026-09-26');
    expect(moscowDate(new Date('2026-09-26T21:00:00Z'))).toBe('2026-09-27');
  });

  it('DD.MM.YYYY → YYYY-MM-DD, несуществующие даты отклоняются', () => {
    expect(parseDottedDate('26.09.2026')).toBe('2026-09-26');
    expect(parseDottedDate(' 01.01.2027 ')).toBe('2027-01-01');
    expect(parseDottedDate('29.02.2026')).toBeUndefined();
    expect(parseDottedDate('2026-09-26')).toBeUndefined();
  });
});

describe('fetchXml', () => {
  it('статус не 2xx — FxSourceError', async () => {
    const { fn } = fakeFetch({ cbr: down });
    await expect(fetchXml(cbrDailyUrl('2026-09-27'), { fetch: fn })).rejects.toThrow(/HTTP 503/);
  });

  it('пустой ответ — FxSourceError', async () => {
    const { fn } = fakeFetch({ cbr: () => xmlResponse('', CBR_CONTENT_TYPE) });
    await expect(fetchXml(cbrDailyUrl('2026-09-27'), { fetch: fn })).rejects.toThrow(/пустой/);
  });

  it('зависший источник обрывается по таймауту', async () => {
    const hanging: FetchFn = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      });
    await expect(
      fetchXml(cbrDailyUrl('2026-09-27'), { fetch: hanging, timeoutMs: 50 }),
    ).rejects.toMatchObject({ name: 'TimeoutError' });
  });
});

describe('runFxFetch', () => {
  let testDb: TestDatabase;
  let db: Database;

  beforeAll(async () => {
    testDb = await createTestDatabase();
    db = testDb.db;
  });

  afterAll(async () => {
    await testDb?.destroy();
  });

  beforeEach(async () => {
    await sql`TRUNCATE fx_rates`.execute(db);
  });

  const rows = () =>
    db.selectFrom('fx_rates').selectAll().orderBy('date').orderBy('source').execute();

  it('берёт курс ЦБ на сегодня по Москве и пишет его без наценки', async () => {
    const { fn, calls } = fakeFetch({ cbr: cbrOk, nbk: nbkOk });
    const result = await runFxFetch({ db, logger, fetch: fn, now: () => NOW });

    expect(result).toEqual({ source: 'cbr', date: '2026-09-26', rate: CBR_RATE });
    expect(calls).toEqual([`${CBR_DAILY_URL}?date_req=27/09/2026`]);
    expect(await rows()).toEqual([
      {
        base: 'RUB',
        quote: 'KZT',
        date: '2026-09-26',
        source: 'cbr',
        rate: String(CBR_RATE),
        fetched_at: NOW,
      },
    ]);
  });

  it('повтор в тот же день обновляет курс и fetched_at, а не добавляет строку', async () => {
    await runFxFetch({ db, logger, fetch: fakeFetch({ cbr: cbrOk }).fn, now: () => NOW });
    const later = new Date(NOW.getTime() + 60 * 60 * 1000);
    const changed = () => xmlResponse(cbrXml(kztValute('20,0000')), CBR_CONTENT_TYPE);
    await runFxFetch({ db, logger, fetch: fakeFetch({ cbr: changed }).fn, now: () => later });

    expect(await rows()).toMatchObject([
      { date: '2026-09-26', source: 'cbr', rate: '5', fetched_at: later },
    ]);
  });

  it('новая дата — новая строка, история не удаляется', async () => {
    await runFxFetch({ db, logger, fetch: fakeFetch({ cbr: cbrOk }).fn, now: () => NOW });
    const monday = () => xmlResponse(cbrXml(kztValute('19,1000'), '29.09.2026'), CBR_CONTENT_TYPE);
    await runFxFetch({
      db,
      logger,
      fetch: fakeFetch({ cbr: monday }).fn,
      now: () => new Date('2026-09-29T09:00:00Z'),
    });
    expect((await rows()).map((row) => row.date)).toEqual(['2026-09-26', '2026-09-29']);
  });

  it('ЦБ недоступен — курс из Нацбанка РК на ту же дату запроса', async () => {
    const { fn, calls } = fakeFetch({ cbr: down, nbk: nbkOk });
    const result = await runFxFetch({ db, logger, fetch: fn, now: () => NOW });

    expect(result).toEqual({ source: 'nbk', date: '2026-09-26', rate: 5.24 });
    expect(calls).toEqual([
      `${CBR_DAILY_URL}?date_req=27/09/2026`,
      `${NBK_RATES_URL}?fdate=27.09.2026`,
    ]);
    expect(await rows()).toMatchObject([{ source: 'nbk', rate: '5.24', date: '2026-09-26' }]);
  });

  it('ответ ЦБ без KZT или с датой позже запрошенной — тоже сбой, идём в фолбэк', async () => {
    const noKzt = () => xmlResponse(cbrXml(''), CBR_CONTENT_TYPE);
    const future = () => xmlResponse(cbrXml(kztValute('19,0865'), '28.09.2026'), CBR_CONTENT_TYPE);
    for (const cbr of [noKzt, future]) {
      const result = await runFxFetch({
        db,
        logger,
        fetch: fakeFetch({ cbr, nbk: nbkOk }).fn,
        now: () => NOW,
      });
      expect(result.source).toBe('nbk');
    }
  });

  it('оба источника недоступны — ошибка, последний известный курс остаётся', async () => {
    await runFxFetch({ db, logger, fetch: fakeFetch({ cbr: cbrOk }).fn, now: () => NOW });
    const before = await rows();

    const { fn, calls } = fakeFetch({ cbr: down, nbk: down });
    const later = () => new Date(NOW.getTime() + 2 * 24 * 60 * 60 * 1000);
    const error = await runFxFetch({ db, logger, fetch: fn, now: later }).catch((e) => e);
    expect(error).toBeInstanceOf(AggregateError);
    expect((error as AggregateError).errors).toHaveLength(2);
    expect(calls).toHaveLength(2);
    expect(await rows()).toEqual(before);
  });

  it('только ЦБ (sources) — без обращения к Нацбанку', async () => {
    const { fn, calls } = fakeFetch({ cbr: down, nbk: nbkOk });
    await expect(
      runFxFetch({ db, logger, fetch: fn, now: () => NOW, sources: ['cbr'] }),
    ).rejects.toBeInstanceOf(AggregateError);
    expect(calls).toHaveLength(1);
    expect(await rows()).toEqual([]);
  });

  it('отменённая задача не идёт в фолбэк', async () => {
    const controller = new AbortController();
    const { fn, calls } = fakeFetch({
      cbr: () => {
        controller.abort(new Error('worker stop'));
        throw new DOMException('aborted', 'AbortError');
      },
      nbk: nbkOk,
    });
    await expect(
      runFxFetch({ db, logger, fetch: fn, now: () => NOW, signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(calls).toHaveLength(1);
    expect(await rows()).toEqual([]);
  });
});
