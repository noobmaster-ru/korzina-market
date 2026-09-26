import { createHash, createHmac } from 'node:crypto';
import type { VerifyResult } from '@tema/platform';
import { validate } from '@tma.js/init-data-node';
import { describe, expect, it } from 'vitest';
import { createTelegramAuth, signInitData } from '../src/index.ts';
import { BOT_TOKEN, OTHER_TOKEN } from './fixtures.ts';

const NOW = Date.UTC(2026, 8, 26, 12, 0, 0);
const HOUR_MS = 3_600_000;

const USER = {
  id: 279058397,
  first_name: 'Vladislav',
  last_name: 'Kibenko',
  username: 'vdkfrost',
  language_code: 'ru',
  allows_write_to_pm: true,
  is_premium: true,
};

function auth(maxAgeSeconds?: number) {
  return createTelegramAuth({
    botToken: BOT_TOKEN,
    now: () => NOW,
    ...(maxAgeSeconds === undefined ? {} : { maxAgeSeconds }),
  });
}

function signAt(msAgo: number, data: Parameters<typeof signInitData>[0] = { user: USER }) {
  return signInitData(data, BOT_TOKEN, new Date(NOW - msAgo));
}

/** Подпись по документации Telegram напрямую, без библиотеки — сверка алгоритма. */
function signManually(params: Record<string, string>, token: string): string {
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const checkString = Object.entries(params)
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');
  const hash = createHmac('sha256', secret).update(checkString).digest('hex');
  return new URLSearchParams({ ...params, hash }).toString();
}

/** Как signManually, но из списка пар: позволяет повторять ключи. */
function signPairs(pairs: Array<[string, string]>, token: string): string {
  const secret = createHmac('sha256', 'WebAppData').update(token).digest();
  const checkString = pairs
    .map(([key, value]) => `${key}=${value}`)
    .sort()
    .join('\n');
  const hash = createHmac('sha256', secret).update(checkString).digest('hex');
  return new URLSearchParams([...pairs, ['hash', hash]]).toString();
}

function expectFailure(result: VerifyResult, code: string, reason: string) {
  expect(result).toEqual({ ok: false, code, reason });
}

describe('createTelegramAuth: валидная initData', () => {
  it('возвращает личность для upsert в user_identities', async () => {
    const raw = signAt(60_000);
    const result = await auth().verify(raw);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.identity).toEqual({
      platform: 'telegram',
      externalId: 279058397,
      username: 'vdkfrost',
      firstName: 'Vladislav',
      lastName: 'Kibenko',
      languageCode: 'ru',
      allowsWriteToPm: true,
      authDate: new Date(Math.floor((NOW - 60_000) / 1000) * 1000),
      launchDataHash: createHash('sha256').update(raw).digest('hex'),
    });
  });

  it('отсутствующие поля профиля — null, флаг allows_write_to_pm — false', async () => {
    const raw = signAt(0, { user: { id: 42, first_name: 'A' } });
    const result = await auth().verify(raw);

    expect(result).toMatchObject({
      ok: true,
      identity: {
        externalId: 42,
        firstName: 'A',
        lastName: null,
        username: null,
        languageCode: null,
        allowsWriteToPm: false,
      },
    });
  });

  it('принимает initData без параметра signature (подпись по алгоритму Telegram)', async () => {
    const raw = signManually(
      {
        auth_date: String(Math.floor(NOW / 1000)),
        query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
        user: JSON.stringify({ id: 99, first_name: 'Б', username: 'b' }),
      },
      BOT_TOKEN,
    );
    expect(raw).not.toContain('signature');
    const result = await auth().verify(raw);
    expect(result).toMatchObject({ ok: true, identity: { externalId: 99, firstName: 'Б' } });
  });

  it('данные на границе порога ещё валидны', async () => {
    const result = await auth(3600).verify(signAt(3600 * 1000));
    expect(result.ok).toBe(true);
  });
});

describe('createTelegramAuth: отказ', () => {
  it('изменённые данные → invalid/signature_invalid', async () => {
    const raw = signAt(0).replace('Vladislav', 'Vladimir');
    expectFailure(await auth().verify(raw), 'invalid', 'signature_invalid');
  });

  it('подпись другим токеном → invalid/signature_invalid', async () => {
    const raw = signInitData({ user: USER }, OTHER_TOKEN, new Date(NOW));
    expectFailure(await auth().verify(raw), 'invalid', 'signature_invalid');
  });

  it('старше порога → expired (по умолчанию 24 ч)', async () => {
    expectFailure(await auth().verify(signAt(25 * HOUR_MS)), 'expired', 'expired');
  });

  it('порог задаётся параметром', async () => {
    expectFailure(await auth(3600).verify(signAt(2 * HOUR_MS)), 'expired', 'expired');
    expect((await auth(3 * 3600).verify(signAt(2 * HOUR_MS))).ok).toBe(true);
  });

  it('подделка со старым auth_date → invalid, а не expired', async () => {
    // init-data-node 2.0.8 при проверке срока ответил бы ExpiredError раньше подписи.
    const forged = signAt(48 * HOUR_MS).replace('Vladislav', 'Vladimir');
    expectFailure(await auth().verify(forged), 'invalid', 'signature_invalid');
  });

  it('нет hash → invalid/hash_missing', async () => {
    const raw = new URLSearchParams(signAt(0));
    raw.delete('hash');
    expectFailure(await auth().verify(raw.toString()), 'invalid', 'hash_missing');
  });

  it('подписано, но без пользователя → invalid/user_missing', async () => {
    const raw = signAt(0, { query_id: 'q', chat_type: 'sender' });
    expectFailure(await auth().verify(raw), 'invalid', 'user_missing');
  });

  it('пользователь с некорректным id → invalid/user_missing', async () => {
    const raw = signManually(
      {
        auth_date: String(Math.floor(NOW / 1000)),
        user: JSON.stringify({ id: '1', first_name: 'x' }),
      },
      BOT_TOKEN,
    );
    expectFailure(await auth().verify(raw), 'invalid', 'user_missing');
  });

  it('мусор и пустая строка → invalid', async () => {
    expectFailure(await auth().verify(''), 'invalid', 'malformed');
    expectFailure(await auth().verify('x'.repeat(20_000)), 'invalid', 'malformed');
    expectFailure(await auth().verify('garbage'), 'invalid', 'hash_missing');
    expectFailure(await auth().verify('hash=abc'), 'invalid', 'auth_date_invalid');
  });

  it('hash правильной длины, но неверный → invalid/signature_invalid', async () => {
    const params = new URLSearchParams(signAt(0));
    const hash = params.get('hash') ?? '';
    // Меняем последний символ: при `===` это самое «долгое» несовпадение.
    params.set('hash', hash.slice(0, -1) + (hash.endsWith('0') ? '1' : '0'));
    expectFailure(await auth().verify(params.toString()), 'invalid', 'signature_invalid');
  });

  it('hash в верхнем регистре → invalid/signature_invalid (как `===` в библиотеке)', async () => {
    const params = new URLSearchParams(signAt(0));
    params.set('hash', (params.get('hash') ?? '').toUpperCase());
    expectFailure(await auth().verify(params.toString()), 'invalid', 'signature_invalid');
  });

  it('hash не hex или не той длины → invalid/signature_invalid', async () => {
    const signed = signAt(0);
    const hash = new URLSearchParams(signed).get('hash') ?? '';
    const variants = [
      'z'.repeat(64),
      // Buffer.from(…, 'hex') обрезал бы невалидный хвост — верный префикс не должен пройти.
      `${hash.slice(0, 62)}zz`,
      `${hash}00`,
      `${hash}z`,
      hash.slice(0, 62),
    ];
    for (const variant of variants) {
      const params = new URLSearchParams(signed);
      params.set('hash', variant);
      expectFailure(await auth().verify(params.toString()), 'invalid', 'signature_invalid');
    }
  });

  it('не разрешает отключить проверку срока', () => {
    expect(() => createTelegramAuth({ botToken: BOT_TOKEN, maxAgeSeconds: 0 })).toThrow(RangeError);
  });
});

describe('createTelegramAuth: паритет с validate() из @tma.js/init-data-node', () => {
  // Своя сборка строки для подписи (ради timingSafeEqual) должна давать те же решения, что и
  // библиотека. Срок библиотеке отключаем: его мы проверяем отдельно, после подписи.
  function libraryReason(raw: string): string {
    try {
      validate(raw, BOT_TOKEN, { expiresIn: 0 });
      return 'ok';
    } catch (error) {
      const name = (error as { name?: unknown }).name;
      if (name === 'SignatureMissingError') return 'hash_missing';
      if (name === 'AuthDateInvalidError') return 'auth_date_invalid';
      if (name === 'SignatureInvalidError') return 'signature_invalid';
      return `unexpected:${String(name)}`;
    }
  }

  function withParam(raw: string, edit: (params: URLSearchParams) => void): string {
    const params = new URLSearchParams(raw);
    edit(params);
    return params.toString();
  }

  const authDate = String(Math.floor(NOW / 1000));
  const user5 = JSON.stringify({ id: 5 });
  // [initData, решение библиотеки] — ожидаемое решение фиксируем явно, чтобы паритет не
  // выполнялся «вхолостую», когда обе стороны отказывают по ошибке в самом тесте.
  const cases: Record<string, readonly [raw: string, libraryVerdict: string]> = {
    'sign(): пользователь': [signAt(0), 'ok'],
    'sign(): query_id, chat_type, chat_instance, start_param': [
      signAt(0, {
        user: USER,
        query_id: 'AAHdF6IQAAAAAN0XohDhrOrc',
        chat_type: 'private',
        chat_instance: '-5316512538542024937',
        start_param: 'ref_42',
      }),
      'ok',
    ],
    'sign(): юникод и спецсимволы в имени': [
      signAt(0, { user: { id: 7, first_name: 'Ёжик & «друзья» = 100%', username: 'ё_ж' } }),
      'ok',
    ],
    'вручную: без signature': [
      signManually({ auth_date: authDate, user: JSON.stringify({ id: 99 }) }, BOT_TOKEN),
      'ok',
    ],
    'вручную: перевод строки в значении': [
      signManually({ auth_date: authDate, user: user5, a: 'x\ny' }, BOT_TOKEN),
      'ok',
    ],
    'вручную: повтор ключа входит в подпись': [
      signPairs(
        [
          ['auth_date', authDate],
          ['user', user5],
          ['a', '2'],
          ['a', '1'],
        ],
        BOT_TOKEN,
      ),
      'ok',
    ],
    'повтор ключа, подписан только первый': [
      `${signManually({ auth_date: authDate, user: user5, a: '1' }, BOT_TOKEN)}&a=2`,
      'signature_invalid',
    ],
    'изменены данные': [signAt(0).replace('Vladislav', 'Vladimir'), 'signature_invalid'],
    'подпись другим токеном': [
      signInitData({ user: USER }, OTHER_TOKEN, new Date(NOW)),
      'signature_invalid',
    ],
    'добавлен параметр': [`${signAt(0)}&extra=1`, 'signature_invalid'],
    'повторный hash: последний неверный': [
      `${signAt(0)}&hash=${'0'.repeat(64)}`,
      'signature_invalid',
    ],
    'повторный hash: последний пустой': [`${signAt(0)}&hash=`, 'hash_missing'],
    'нет hash': [withParam(signAt(0), (p) => p.delete('hash')), 'hash_missing'],
    'auth_date не число': [
      withParam(signAt(0), (p) => p.set('auth_date', 'abc')),
      'auth_date_invalid',
    ],
    'нет auth_date': [withParam(signAt(0), (p) => p.delete('auth_date')), 'auth_date_invalid'],
  };

  for (const [name, [raw, libraryVerdict]] of Object.entries(cases)) {
    it(name, async () => {
      expect(libraryReason(raw)).toBe(libraryVerdict);
      const result = await auth().verify(raw);
      const ours = result.ok ? 'ok' : result.reason;
      // user_missing — наша проверка после подписи; для библиотеки такие данные валидны.
      expect(ours === 'user_missing' ? 'ok' : ours).toBe(libraryVerdict);
    });
  }
});
