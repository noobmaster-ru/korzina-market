import { beforeEach, describe, expect, it, vi } from 'vitest';

const sdk = vi.hoisted(() => {
  const state = { available: true, throwOnCall: false };
  function linkFn() {
    const fn = vi.fn((_url: string) => {
      if (state.throwOnCall) {
        throw new Error('InvalidArgumentsError');
      }
    });
    return Object.assign(fn, { isAvailable: () => state.available });
  }
  return { state, openLink: linkFn(), openTelegramLink: linkFn() };
});

vi.mock('@tma.js/sdk-react', () => ({
  openLink: sdk.openLink,
  openTelegramLink: sdk.openTelegramLink,
  retrieveRawInitData: () => {
    throw new Error('LaunchParamsRetrieveError');
  },
}));

const { openContact, toExternalUrl, toTelegramUrl } = await import('../src/platform/contacts.ts');
const { getRawInitData, openLink } = await import('../src/platform/links.ts');

beforeEach(() => {
  sdk.state.available = true;
  sdk.state.throwOnCall = false;
  sdk.openLink.mockClear();
  sdk.openTelegramLink.mockClear();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('toTelegramUrl', () => {
  it.each([
    ['supplier_bot', 'https://t.me/supplier_bot'],
    ['@supplier_bot', 'https://t.me/supplier_bot'],
    [' @Supplier ', 'https://t.me/Supplier'],
    ['t.me/supplier', 'https://t.me/supplier'],
    ['https://t.me/supplier', 'https://t.me/supplier'],
    ['http://telegram.me/supplier?start=x', 'https://t.me/supplier?start=x'],
    ['https://t.me/+AbCdEf', 'https://t.me/+AbCdEf'],
    // Точка в конце хоста (FQDN) — тот же t.me.
    ['https://t.me./supplier', 'https://t.me/supplier'],
  ])('%s → %s', (value, expected) => {
    expect(toTelegramUrl(value)).toBe(expected);
  });

  it.each([
    '',
    'https://evil.example/t.me',
    'tg://resolve?domain=x',
    'ab',
    'javascript:alert(1)',
    // Не ссылки: телефон (формат не задан, §19 п. 37), e-mail, голый хост без пути.
    '+79991234567',
    'supplier@mail.ru',
    't.me',
    'https://t.me/',
    // userinfo: адрес выглядит как одно, а ведёт на другое.
    'https://evil.example@t.me/supplier',
    // userinfo после `/` и `\`, которые парсер URL пропускает перед хостом.
    '//evil.example@t.me/supplier',
    '/\\evil.example@t.me/supplier',
    'https:\\/evil.example@t.me/supplier',
    'https:evil.example@t.me/supplier',
    '//user:pass@t.me/supplier',
    '//@t.me/supplier',
  ])('отклоняет %j', (value) => {
    expect(toTelegramUrl(value)).toBeNull();
  });
});

describe('toExternalUrl', () => {
  it.each([
    ['https://example.ru/shop', 'https://example.ru/shop'],
    ['vk.com/supplier', 'https://vk.com/supplier'],
    [' vk.com/@supplier ', 'https://vk.com/@supplier'],
    ['http://wa.me/79990000000', 'http://wa.me/79990000000'],
    ['https://max.ru/supplier', 'https://max.ru/supplier'],
    ['магазин.рф', 'https://xn--80aairftm.xn--p1ai/'],
    ['https://shop.example.co.uk:8443/a?b=1', 'https://shop.example.co.uk:8443/a?b=1'],
    // `@` в пути, запросе и фрагменте — не userinfo.
    ['https://example.ru/a?b=c@d#e@f', 'https://example.ru/a?b=c@d#e@f'],
    // `_` в метке: DNS его допускает, парсер URL и браузеры такие адреса открывают.
    ['https://my_shop.example.ru/', 'https://my_shop.example.ru/'],
    ['http://_.example.ru', 'http://_.example.ru/'],
    // Точка в конце хоста (FQDN, конец скопированного предложения) — снимаем: сайт тот же.
    ['shop.ru.', 'https://shop.ru/'],
    ['https://vk.com./supplier', 'https://vk.com/supplier'],
  ])('%s → %s', (value, expected) => {
    expect(toExternalUrl(value)).toBe(expected);
  });

  it.each([
    '',
    'javascript:alert(1)',
    'data:text/html,x',
    'tg://resolve?domain=x',
    'mailto:supplier@mail.ru',
    'tel:+79991234567',
    // Не ссылки — раньше превращались в https://+79991234567/, https://supplier@mail.ru/ и т. п.
    '+79991234567',
    '+7 999 123-45-67',
    '89991234567',
    'supplier@mail.ru',
    '@supplier',
    '@supplier.ru',
    'supplier',
    'localhost',
    'https://localhost/',
    'https://192.168.0.1/',
    'https://+79991234567',
    // userinfo: показывает evil.com, а ведёт на vk.com (и наоборот — через обратный слеш).
    'https://evil.com@vk.com',
    'https://@vk.com',
    'https://evil.com\\@vk.com',
    // userinfo после `/` и `\`, которые парсер URL пропускает перед хостом: проверка строки
    // до разбора их не видела, username/password проверяем на разобранном URL.
    '//evil.com@vk.com',
    '/\\evil.com@vk.com',
    'https:\\/evil.com@vk.com',
    'https:evil.com@vk.com',
    'HTTPS:\\\\Evil.com@VK.com',
    '//user:pass@vk.com/x',
    'https://evil.com%40@vk.com',
    // Табуляцию и перевод строки парсер вырезает из середины: `https://evil.com@vk.com`.
    'https://evil.com\t@vk.com',
    'https:/\n/evil.com@vk.com',
    // Пустой userinfo парсер отбрасывает бесследно — ловим `@` в строке.
    'https://:@vk.com',
    '//@vk.com',
    '/\\:@vk.com',
    'https:\\@vk.com',
    // Не адрес сайта: пустая метка, `_` в домене верхнего уровня.
    'https://vk..com',
    'https://vk.com..',
    'https://.vk.com',
    'https://example.r_u/',
  ])('отклоняет %j', (value) => {
    expect(toExternalUrl(value)).toBeNull();
  });
});

describe('openContact (§5.2)', () => {
  it('telegram → openTelegramLink с https://t.me/…', () => {
    expect(openContact('telegram', '@supplier')).toBe(true);
    expect(sdk.openTelegramLink).toHaveBeenCalledWith('https://t.me/supplier');
    expect(sdk.openLink).not.toHaveBeenCalled();
  });

  it.each(['website', 'vk', 'whatsapp', 'max', 'other'] as const)(
    '%s → openLink во внешнем браузере',
    (type) => {
      expect(openContact(type, 'https://example.ru/')).toBe(true);
      expect(sdk.openLink).toHaveBeenCalledWith('https://example.ru/');
      expect(sdk.openTelegramLink).not.toHaveBeenCalled();
    },
  );

  it('вызов синхронный: ссылка уходит клиенту до возврата из обработчика тапа', () => {
    openContact('website', 'https://example.ru/');
    expect(sdk.openLink).toHaveBeenCalledTimes(1);
  });

  it('некорректное значение — ничего не открываем', () => {
    expect(openContact('telegram', 'https://evil.example/')).toBe(false);
    expect(openContact('website', 'javascript:alert(1)')).toBe(false);
    expect(sdk.openLink).not.toHaveBeenCalled();
    expect(sdk.openTelegramLink).not.toHaveBeenCalled();
  });

  it.each([
    ['whatsapp', '+79991234567'],
    ['other', '+7 999 123-45-67'],
    ['other', 'supplier@mail.ru'],
    ['vk', '@supplier'],
    ['max', 'supplier'],
  ] as const)('%s: %j — не ссылка, формат [уточнить] §19 п. 37 → false', (type, value) => {
    expect(openContact(type, value)).toBe(false);
    expect(sdk.openLink).not.toHaveBeenCalled();
    expect(sdk.openTelegramLink).not.toHaveBeenCalled();
  });

  it('вне Telegram методы недоступны — false без вызова', () => {
    sdk.state.available = false;
    expect(openContact('telegram', '@supplier')).toBe(false);
    expect(openLink('https://example.ru/')).toBe(false);
    expect(sdk.openTelegramLink).not.toHaveBeenCalled();
    expect(sdk.openLink).not.toHaveBeenCalled();
  });

  it('ошибка SDK не всплывает в обработчик', () => {
    sdk.state.throwOnCall = true;
    expect(openLink('https://example.ru/')).toBe(false);
  });
});

describe('getRawInitData', () => {
  it('вне Telegram — undefined, без исключения', () => {
    expect(getRawInitData()).toBeUndefined();
  });
});
