import { describe, expect, it } from 'vitest';
import { basketLink } from '../src/basket.ts';
import { probeEndpoint, probeJsonShape, probePageState } from '../src/basket-probe.ts';
import { MarketplaceError, productLink } from '../src/url.ts';

describe('общая корзина WB: вход до запуска браузера', () => {
  it('нормализует домен, сохраняет регистр opaque ID, удаляет fragment', () => {
    const link = basketLink(' https://wildberries.ru/basket?shareId=Public_AB-123#tracking\n');
    expect(link).toEqual({
      marketplace: 'wildberries',
      share_id: 'Public_AB-123',
      canonical_url: 'https://www.wildberries.ru/basket?shareId=Public_AB-123',
    });
    expect(() => productLink(new URL(link.canonical_url))).toThrow(MarketplaceError);
  });
  it.each([
    'http://www.wildberries.ru/basket?shareId=example',
    'https://wildberries.ru.evil.test/basket?shareId=example',
    'https://evilwildberries.ru/basket?shareId=example',
    'https://www.wildberries.ru./basket?shareId=example',
    'https://user:pass@www.wildberries.ru/basket?shareId=example',
    'https://www.wildberries.ru:8443/basket?shareId=example',
    'https://127.0.0.1/basket?shareId=example',
    'https://[::1]/basket?shareId=example',
    'file:///etc/passwd',
    'https://www.wildberries.ru/catalog/103366108/detail.aspx',
    'https://www.wildberries.ru/basket/',
    'https://www.wildberries.ru/basket',
    'https://www.wildberries.ru/basket?shareId=',
    'https://www.wildberries.ru/basket?shareId=first&shareId=second',
    'https://www.wildberries.ru/basket?shareId=example&redirect=http://localhost',
    'https://www.wildberries.ru/basket?shareId=with%20space',
    'https://www.wildberries.ru/basket?shareId=%0Aexample',
    `https://www.wildberries.ru/basket?shareId=${'a'.repeat(129)}`,
    `https://www.wildberries.ru/basket?shareId=example#${'a'.repeat(2048)}`,
    'https://www.wildberries.ru/basket?shareId=example\x00',
    'не ссылка',
  ])('отвергает %s до загрузки', (raw) => {
    expect(() => basketLink(raw)).toThrow(MarketplaceError);
  });
});

describe('приватность и конечные результаты диагностики', () => {
  it('не пишет shareId, токен, credentials, fragment или ID товара в endpoint', () => {
    const summary = probeEndpoint(
      'https://user:pass@www.wildberries.ru/api/v1/basket/PrivateId/products/103366108?shareId=PrivateId&token=secret#secret',
      'PrivateId',
    );
    expect(summary).toEqual({
      origin: 'https://www.wildberries.ru',
      path: '/api/v1/basket/[segment]/products/[segment]',
      query_keys: ['shareId', 'token'],
    });
    expect(JSON.stringify(summary)).not.toMatch(/PrivateId|secret|user:pass|103366108/);
  });
  it('скрывает percent-encoded и двойной percent-encoded shareId в path', () => {
    for (const encoded of ['%50rivateId', '%2550rivateId'])
      expect(probeEndpoint(`https://www.wildberries.ru/basket/${encoded}`, 'PrivateId').path).toBe(
        '/basket/[segment]',
      );
  });
  it('сохраняет только счётчики известных полей JSON, без содержимого корзины', () => {
    const summary = probeJsonShape({
      items: [{ nmId: 103366108, quantity: 2, title: 'Личное название', user: 'Покупатель' }],
      token: 'secret',
      shareId: 'PrivateId',
    });
    expect(summary).toEqual({ items: 1, nmId: 1, quantity: 1 });
    expect(JSON.stringify(summary)).not.toMatch(/103366108|Личное|Покупатель|secret|PrivateId/);
  });
  it('ограничивает обход глубоких и широких данных', () => {
    expect(probeJsonShape({ items: Array.from({ length: 10000 }, () => ({ nmId: 1 })) }).nmId).toBe(
      100,
    );
    let nested: unknown = { nmId: 1 };
    for (let depth = 0; depth < 20; depth++) nested = { data: nested };
    expect(probeJsonShape(nested).nmId).toBeUndefined();
  });
  it('защита не выдаётся за пустую/успешно разобранную корзину', () => {
    expect(probePageState(498, '')).toBe('source_blocked');
    expect(probePageState(200, 'Подозрительная активность')).toBe('source_blocked');
    expect(probePageState(401, 'Вход в аккаунт')).toBe('login_hint');
    expect(probePageState(200, 'Корзина')).toBe('page_loaded');
    expect(probePageState(undefined, '')).toBe('source_unavailable');
  });
});
