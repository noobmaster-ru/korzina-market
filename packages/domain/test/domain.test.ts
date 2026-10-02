import { describe, expect, it } from 'vitest';
import {
  accessUntil,
  CONTACT_TYPES,
  daysLeft,
  discountPercent,
  discountTone,
  findContactsInText,
  hasAccess,
  kopecksToKzt,
  kztPerRubFromCbr,
  kztPerRubWithMarkup,
  normalizeCatalogName,
  normalizePhoneDigits,
  RENEWAL_GRACE_MS,
  resolveAccess,
  subscriptionAccessEnd,
  subscriptionLapsed,
  subscriptionPaidUntil,
  trialEndsAt,
  validateContact,
} from '../src/index.ts';

const at = (iso: string) => new Date(iso);
const NOW = at('2026-09-27T12:00:00Z');

describe('доступ (§8.1)', () => {
  it('без триала и подписок — inactive, until = null', () => {
    expect(resolveAccess({ trialEndsAt: null }, NOW)).toEqual({
      state: 'inactive',
      until: null,
      endsAt: null,
      hasAccess: false,
    });
    expect(accessUntil({ trialEndsAt: null })).toBeNull();
  });

  it('идёт триал — trial до trial_ends_at; закончился — inactive', () => {
    const ends = at('2026-10-27T12:00:00Z');
    expect(resolveAccess({ trialEndsAt: ends }, NOW)).toEqual({
      state: 'trial',
      until: ends,
      endsAt: ends,
      hasAccess: true,
    });
    expect(resolveAccess({ trialEndsAt: ends }, ends).hasAccess).toBe(false);
    expect(accessUntil({ trialEndsAt: at('2026-09-01T00:00:00Z') })).toEqual(
      at('2026-09-01T00:00:00Z'),
    );
    expect(hasAccess({ trialEndsAt: at('2026-09-01T00:00:00Z') }, NOW)).toBe(false);
  });

  it('access_until = max(триал, период, grace только для past_due)', () => {
    const sources = {
      trialEndsAt: at('2026-10-01T00:00:00Z'),
      subscriptions: [
        {
          status: 'expired' as const,
          autoRenew: false,
          currentPeriodEnd: at('2027-01-01T00:00:00Z'),
          graceUntil: null,
        },
        {
          status: 'active' as const,
          autoRenew: false,
          currentPeriodEnd: at('2026-10-20T00:00:00Z'),
          graceUntil: at('2026-12-01T00:00:00Z'),
        },
      ],
    };
    // expired не считается; grace у active не считается.
    expect(accessUntil(sources)).toEqual(at('2026-10-20T00:00:00Z'));
    expect(resolveAccess(sources, NOW)).toMatchObject({ state: 'paid', hasAccess: true });
  });

  it('past_due: доступ до grace, состояние past_due', () => {
    const sources = {
      trialEndsAt: null,
      subscriptions: [
        {
          status: 'past_due' as const,
          autoRenew: false,
          currentPeriodEnd: at('2026-09-26T00:00:00Z'),
          graceUntil: at('2026-10-01T00:00:00Z'),
        },
      ],
    };
    expect(resolveAccess(sources, NOW)).toEqual({
      state: 'past_due',
      until: at('2026-10-01T00:00:00Z'),
      endsAt: at('2026-10-01T00:00:00Z'),
      hasAccess: true,
    });
  });

  it('подписка во время триала важнее триала (остаток триала сгорает)', () => {
    const sources = {
      trialEndsAt: at('2026-10-10T00:00:00Z'),
      subscriptions: [
        {
          status: 'active' as const,
          autoRenew: false,
          currentPeriodEnd: at('2026-10-27T00:00:00Z'),
          graceUntil: null,
        },
      ],
    };
    expect(resolveAccess(sources, NOW)).toEqual({
      state: 'paid',
      until: at('2026-10-27T00:00:00Z'),
      endsAt: at('2026-10-27T00:00:00Z'),
      hasAccess: true,
    });
  });

  it('запас на продление 24 ч: доступ у активной подписки с автопродлением после конца периода', () => {
    const end = at('2026-09-27T11:00:00Z');
    const subscription = {
      status: 'active' as const,
      autoRenew: true,
      currentPeriodEnd: end,
      graceUntil: null,
    };
    const renewing = { trialEndsAt: null, subscriptions: [subscription] };
    // Период кончился час назад, списание ещё идёт: доступ есть, «до» — конец периода, а
    // кончится доступ через сутки после него.
    expect(resolveAccess(renewing, NOW)).toEqual({
      state: 'paid',
      until: end,
      endsAt: new Date(end.getTime() + RENEWAL_GRACE_MS),
      hasAccess: true,
    });
    expect(accessUntil(renewing)).toEqual(end);
    expect(RENEWAL_GRACE_MS).toBe(24 * 60 * 60 * 1000);
    // Сутки после конца периода — всё.
    const dayLater = new Date(end.getTime() + RENEWAL_GRACE_MS);
    expect(resolveAccess(renewing, dayLater)).toEqual({
      state: 'inactive',
      until: null,
      endsAt: null,
      hasAccess: false,
    });
    // Без автопродления запаса нет.
    const canceled = {
      trialEndsAt: null,
      subscriptions: [{ ...subscription, autoRenew: false }],
    };
    expect(resolveAccess(canceled, NOW).hasAccess).toBe(false);
  });

  it('subscriptionLapsed: период, запас и grace прошли; истёкшая — всегда', () => {
    const base = {
      status: 'active' as const,
      autoRenew: false,
      currentPeriodEnd: at('2026-09-27T12:00:00Z'),
      graceUntil: null,
    };
    expect(subscriptionLapsed(base, NOW)).toBe(true);
    expect(subscriptionLapsed({ ...base, autoRenew: true }, NOW)).toBe(false);
    expect(
      subscriptionLapsed(
        { ...base, status: 'past_due', graceUntil: at('2026-09-28T00:00:00Z') },
        NOW,
      ),
    ).toBe(false);
    expect(subscriptionLapsed({ ...base, status: 'expired' }, at('2026-01-01T00:00:00Z'))).toBe(
      true,
    );
    expect(subscriptionAccessEnd({ ...base, autoRenew: true })).toEqual(at('2026-09-28T12:00:00Z'));
    expect(subscriptionPaidUntil({ ...base, autoRenew: true })).toEqual(base.currentPeriodEnd);
  });

  it('daysLeft — floor [9291], trialEndsAt — +N суток', () => {
    expect(daysLeft(at('2026-10-27T05:29:00Z'), at('2026-09-27T12:00:00Z'))).toBe(29);
    expect(daysLeft(at('2026-09-27T11:00:00Z'), NOW)).toBe(0);
    expect(daysLeft(null, NOW)).toBe(0);
    expect(trialEndsAt(NOW, 30)).toEqual(at('2026-10-27T12:00:00Z'));
  });
});

describe('скидка (§6.2, §19 п. 30)', () => {
  it('сверено с 9318: 999/1500 → 33, 200/1500 → 87; в копейках так же', () => {
    expect(discountPercent(999, 1500)).toBe(33);
    expect(discountPercent(200, 1500)).toBe(87);
    expect(discountPercent(99_900, 150_000)).toBe(33);
    expect(discountPercent(20_000, 150_000)).toBe(87);
  });

  it('нет старой цены или она не больше цены — null', () => {
    expect(discountPercent(1000, null)).toBeNull();
    expect(discountPercent(1000, 1000)).toBeNull();
    expect(discountPercent(1000, 900)).toBeNull();
  });

  it('округление половины вверх, без ошибок float', () => {
    // (800 − 700) / 800 = 12,5% → 13.
    expect(discountPercent(700, 800)).toBe(13);
    expect(discountPercent(1, 3)).toBe(67);
  });

  it('цвет бейджа: < 50 лаймовый, ≥ 50 красный', () => {
    expect(discountTone(33)).toBe('lime');
    expect(discountTone(49)).toBe('lime');
    expect(discountTone(50)).toBe('red');
    expect(discountTone(87)).toBe('red');
  });
});

describe('курс KZT (§8.5)', () => {
  it('наценка в процентах: 5,24 + 13% ≈ 5,92; без наценки — как есть', () => {
    expect(kztPerRubWithMarkup(5.24, 0)).toBe(5.24);
    expect(kztPerRubWithMarkup(5.24, 13)).toBe(5.9212);
    expect(() => kztPerRubWithMarkup(0, 0)).toThrow(RangeError);
    expect(() => kztPerRubWithMarkup(5, -1)).toThrow(RangeError);
  });

  it('цена в тенге округляется до целых', () => {
    // 1 700 ₽ по 5,94 = 10 098 ₸.
    expect(kopecksToKzt(170_000, 5.94)).toBe(10_098);
    expect(kopecksToKzt(99_950, 5.2437)).toBe(5241);
  });

  it('курс ЦБ: рубли за 100 тенге → тенге за рубль', () => {
    expect(kztPerRubFromCbr('19,0712', 100)).toBe(5.243509);
    expect(kztPerRubFromCbr(19.0712, 100)).toBe(5.243509);
    expect(() => kztPerRubFromCbr('abc', 100)).toThrow(RangeError);
    expect(() => kztPerRubFromCbr('19,07', 0)).toThrow(RangeError);
  });
});

describe('validateContact (§19 п. 37)', () => {
  const ok = (type: Parameters<typeof validateContact>[0], value: string) => {
    const result = validateContact(type, value);
    if (!result.ok) throw new Error(`${type} ${value}: ${result.reason}`);
    return result.value;
  };

  it('все типы из CONTACT_TYPES поддержаны', () => {
    expect([...CONTACT_TYPES].sort()).toEqual(
      ['max', 'other', 'telegram', 'vk', 'website', 'whatsapp'].sort(),
    );
  });

  it('telegram → https://t.me/<username> [9303]', () => {
    for (const input of [
      '@shop_msk',
      'shop_msk',
      't.me/shop_msk',
      'https://t.me/shop_msk',
      'http://telegram.me/shop_msk/',
      ' https://www.t.me/shop_msk ',
      'tg://resolve?domain=shop_msk',
    ]) {
      expect(ok('telegram', input), input).toBe('https://t.me/shop_msk');
    }
    expect(ok('telegram', 'https://t.me/+AbCdEf12345')).toBe('https://t.me/+AbCdEf12345');
    expect(ok('telegram', 't.me/joinchat/AbCdEf12345')).toBe('https://t.me/joinchat/AbCdEf12345');
    expect(ok('telegram', '@abcd')).toBe('https://t.me/abcd');
  });

  it('telegram: неверные значения', () => {
    for (const input of [
      '@1shop',
      '@ab',
      'shop_',
      'https://example.com/shop',
      'https://t.me/',
      'tg://msg?text=hi',
      'javascript:alert(1)',
    ]) {
      expect(validateContact('telegram', input), input).toEqual({
        ok: false,
        reason: 'invalid_format',
      });
    }
    expect(validateContact('telegram', '   ')).toEqual({ ok: false, reason: 'empty' });
    expect(validateContact('telegram', `@${'a'.repeat(3000)}`)).toEqual({
      ok: false,
      reason: 'too_long',
    });
  });

  it('website и other — http(s), без схемы добавляется https, кириллица сохраняется', () => {
    expect(ok('website', 'shop.ru')).toBe('https://shop.ru');
    expect(ok('website', 'http://shop.ru/catalog?x=1')).toBe('http://shop.ru/catalog?x=1');
    expect(ok('website', 'магазин.рф')).toBe('https://магазин.рф');
    expect(ok('other', 'https://ozon.ru/seller/1')).toBe('https://ozon.ru/seller/1');
    for (const input of [
      'localhost',
      'ftp://shop.ru',
      'javascript:alert(1)',
      'https://u:p@shop.ru',
    ]) {
      expect(validateContact('website', input).ok, input).toBe(false);
    }
  });

  it('vk → https://vk.com/<путь>', () => {
    expect(ok('vk', 'vk.com/shop')).toBe('https://vk.com/shop');
    expect(ok('vk', 'https://m.vk.com/club123')).toBe('https://vk.com/club123');
    expect(ok('vk', 'https://vk.ru/shop.msk')).toBe('https://vk.com/shop.msk');
    expect(ok('vk', 'id12345')).toBe('https://vk.com/id12345');
    expect(validateContact('vk', 'vk.com').ok).toBe(false);
    expect(validateContact('vk', 'https://ok.ru/shop').ok).toBe(false);
  });

  it('whatsapp → https://wa.me/<цифры>', () => {
    expect(ok('whatsapp', '+7 (999) 123-45-67')).toBe('https://wa.me/79991234567');
    expect(ok('whatsapp', '8 999 123 45 67')).toBe('https://wa.me/79991234567');
    expect(ok('whatsapp', 'wa.me/77011234567')).toBe('https://wa.me/77011234567');
    expect(ok('whatsapp', 'https://wa.me/message/EWXKCIF5HE6AG1')).toBe(
      'https://wa.me/message/EWXKCIF5HE6AG1',
    );
    expect(ok('whatsapp', 'https://api.whatsapp.com/send?phone=79991234567')).toBe(
      'https://wa.me/79991234567',
    );
    expect(ok('whatsapp', 'https://chat.whatsapp.com/AbCdEfGhIj12')).toBe(
      'https://chat.whatsapp.com/AbCdEfGhIj12',
    );
    expect(validateContact('whatsapp', '12345').ok).toBe(false);
    expect(validateContact('whatsapp', 'https://wa.me/').ok).toBe(false);
    expect(validateContact('whatsapp', 'https://wa.me/message/').ok).toBe(false);
    expect(validateContact('whatsapp', 'https://wa.me/message/code/extra').ok).toBe(false);
  });

  it('max — ссылка на max.ru [решение 10]', () => {
    expect(ok('max', 'https://max.ru/shop')).toBe('https://max.ru/shop');
    expect(ok('max', 'web.max.ru/u/abc')).toBe('https://web.max.ru/u/abc');
    expect(validateContact('max', 'https://notmax.ru/shop').ok).toBe(false);
    expect(validateContact('max', 'https://max.ru/').ok).toBe(false);
  });

  it('normalizePhoneDigits', () => {
    expect(normalizePhoneDigits('+7 701 123 45 67')).toBe('77011234567');
    expect(normalizePhoneDigits('+8 999 123 45 67')).toBe('89991234567');
    expect(normalizePhoneDigits('abc')).toBeNull();
    expect(normalizePhoneDigits('123')).toBeNull();
  });
});

describe('findContactsInText (§6.2 п. 4)', () => {
  const kinds = (text: string) => findContactsInText(text).map((m) => [m.kind, m.match]);

  it('находит @username, t.me/, tg:// и телефоны', () => {
    const text =
      'Пишите @shop_msk или https://t.me/shop_msk, tg://resolve?domain=x, звоните +7 (999) 123-45-67 или 8 999 123 45 67';
    expect(kinds(text)).toEqual([
      ['username', '@shop_msk'],
      ['telegram_link', 'https://t.me/shop_msk'],
      ['tg_link', 'tg://resolve?domain=x'],
      ['phone', '+7 (999) 123-45-67'],
      ['phone', '8 999 123 45 67'],
    ]);
  });

  it('не срабатывает на email, размеры, цены и артикулы', () => {
    expect(
      kinds(
        'Почта shop@mail.ru. Размеры 40 42 44 46 48 50. Цена 1 500 ₽, старая 2 000 ₽. Арт. 12345. Состав: 95% хлопок',
      ),
    ).toEqual([]);
  });

  it('ссылка без протокола и telegram.me', () => {
    expect(kinds('канал t.me/shop и telegram.me/shop2')).toEqual([
      ['telegram_link', 't.me/shop'],
      ['telegram_link', 'telegram.me/shop2'],
    ]);
  });

  it('позиция совпадения — индекс в строке', () => {
    const [match] = findContactsInText('x @shop_msk');
    expect(match).toEqual({ kind: 'username', match: '@shop_msk', index: 2 });
  });
});

describe('normalizeCatalogName', () => {
  it('NFC и обрезка пробелов, emoji сохраняются', () => {
    expect(normalizeCatalogName('  🔥 Мойдодыр '.normalize('NFD'))).toBe('🔥 Мойдодыр');
  });
});
