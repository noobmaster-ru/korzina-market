import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  allowedUrl,
  extractProduct,
  inputUrl,
  MarketplaceError,
  productLink,
  publicAddress,
  resolveProduct,
  resolveWildberries,
} from '../src/index.ts';

const url = 'https://market.yandex.ru/card/pizhama-mozuleva/4715107147';
const link = productLink(new URL(url));
const fixture = readFileSync(new URL('./fixtures/yandex-product.json', import.meta.url), 'utf8');
describe('resolver: URL и SSRF до загрузки', () => {
  it.each([
    'https://ozon.ru.evil.com/product/123/',
    'https://evilozon.ru/product/123/',
    'https://u:p@ozon.ru/product/123/',
    'http://ozon.ru/product/123/',
    'https://ozon.ru:8080/product/123/',
    'https://127.0.0.1/product/123/',
    'https://[::1]/product/123/',
    'file:///etc/passwd',
    'https://market.yandex.ru./card/a/123',
  ])('%s запрещён', (raw) => expect(() => allowedUrl(raw)).toThrow(MarketplaceError));
  it.each([
    '0.0.0.1',
    '10.1.2.3',
    '100.64.1.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '198.18.0.1',
    '203.0.113.1',
    '224.0.0.1',
    '240.0.0.1',
    '::1',
    '::',
    'fc00::1',
    'fe80::1',
    '::ffff:127.0.0.1',
    '2001:db8::1',
    '2002:7f00:1::',
  ])('служебный адрес %s', (ip) => expect(publicAddress(ip)).toBe(false));
  it.each(['1.1.1.1', '8.8.8.8', '2606:4700:4700::1111'])('публичный адрес %s', (ip) =>
    expect(publicAddress(ip)).toBe(true),
  );
  it('текст Поделиться и две ссылки', () => {
    expect(inputUrl(`Пижама ${url}`).href).toBe(url);
    expect(() => inputUrl(`${url} ${url}`)).toThrow();
    expect(() => inputUrl(url + 'x'.repeat(2048))).toThrow();
    expect(() => inputUrl(`https://market.yandex.ru/card/${'я'.repeat(400)}/123`)).toThrow();
  });
  it.each(['103366108', ' \n103366108\t ', '000103366108'])(
    'артикул %s имеет тот же WB URL и ключ, что ссылка',
    (raw) => {
      const direct = productLink(
        new URL('https://www.wildberries.ru/catalog/103366108/detail.aspx'),
      );
      expect(productLink(inputUrl(raw))).toEqual(direct);
    },
  );
  it.each(['0', '000', '1'.repeat(25), '103366108 28696396', '103366108.0', '-103366108'])(
    'невалидный артикул %s не превращается в URL',
    (raw) => expect(() => inputUrl(raw)).toThrow(MarketplaceError),
  );
  it('сохраняет вариант и убирает tracking', () => {
    const first = productLink(
      new URL('https://ozon.ru/product/a-123/?utm_source=share&variant=2#photo'),
    );
    expect(first.canonical_url).toBe('https://www.ozon.ru/product/a-123/?variant=2');
    expect(first.key).not.toBe(
      productLink(new URL('https://ozon.ru/product/a-123/?variant=3')).key,
    );
  });
  it.each([
    'https://ozon.ru/category/a/',
    'https://market.yandex.ru/search?text=a',
    'https://wildberries.ru/catalog/men.aspx',
    'https://www.wildberries.ru/basket?shareId=example',
  ])('раздел %s не загружается', async (raw) => {
    const load = vi.fn();
    await expect(resolveProduct(raw, AbortSignal.timeout(100), load)).rejects.toThrow();
    expect(load).not.toHaveBeenCalled();
  });
});
describe('целевой Product', () => {
  it('WB: проверенная CDN-фикстура, ID и достоверные характеристики', async () => {
    const data = readFileSync(new URL('./fixtures/wb-28696396.json', import.meta.url), 'utf8');
    const wb = productLink(new URL('https://www.wildberries.ru/catalog/28696396/detail.aspx'));
    const loader = async (resource: URL) => ({ url: resource, body: data, status: 200 });
    const result = await resolveWildberries(wb, AbortSignal.timeout(1000), loader);
    expect(result.attributes.Пол).toBe('Женский');
    expect(result.extraction_method).toBe('wb-cdn');
    await expect(
      resolveWildberries({ ...wb, product_id: '28696395' }, AbortSignal.timeout(1000), loader),
    ).rejects.toMatchObject({ code: 'title_not_found' });
  });
  it('настоящая обезличенная фикстура Маркета', () => {
    const product = extractProduct(`<script type="application/ld+json">${fixture}</script>`, link);
    expect(product.title).toBe('Пижама');
    expect(product.attributes).toEqual({});
  });
  it('рекомендация перед товаром, graph, SKU отличный от ID карточки', () => {
    const node = {
      '@graph': [
        { '@type': 'Product', name: 'Рекомендация', sku: '1' },
        { '@type': 'Product', name: 'Пижама', sku: '22', url },
      ],
    };
    expect(
      extractProduct(`<script type='application/ld+json'>${JSON.stringify(node)}</script>`, link)
        .title,
    ).toBe('Пижама');
  });
  it.each([
    '<title>Вы не робот?</title>',
    '<script type="application/ld+json">{"@type":"Product","name":"Рекомендация","sku":"1"}</script>',
    '<title>Пижама</title>',
    '<script type="application/ld+json">{bad}</script>',
  ])('не угадывает название', (html) => expect(() => extractProduct(html, link)).toThrow());
  it('короткую ссылку раскрывает loader, проверяет конечный URL', async () => {
    const product = await resolveProduct(
      'https://market.yandex.ru/cc/abc',
      AbortSignal.timeout(100),
      async () => ({
        url: new URL(url),
        body: `<script type="application/ld+json">${fixture}</script>`,
        status: 200,
      }),
    );
    expect(product.title).toBe('Пижама');
  });
  it('редирект карточки на CAPTCHA — недоступный источник, а не ошибка ввода', async () => {
    await expect(
      resolveProduct(url, AbortSignal.timeout(100), async () => ({
        url: new URL('https://market.yandex.ru/showcaptcha'),
        body: '<title>CAPTCHA</title>',
        status: 200,
      })),
    ).rejects.toMatchObject({ code: 'source_unavailable' });
  });
});
