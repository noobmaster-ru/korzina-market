import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const dns = vi.hoisted(() => ({ addresses: [{ address: '1.1.1.1', family: 4 }] }));
const net = vi.hoisted(() => ({
  actual: '1.1.1.1',
  body: Buffer.from('ok'),
  encoding: undefined as string | undefined,
  status: 200,
  location: undefined as string | undefined,
  calls: 0,
  pinned: [] as unknown[],
  hang: '' as '' | 'dns' | 'body',
}));
vi.mock('node:dns', () => ({
  lookup: (
    _host: unknown,
    _options: unknown,
    callback: (error: null, addresses: unknown) => void,
  ) => callback(null, dns.addresses),
}));
vi.mock('node:https', () => ({
  request: (
    _url: unknown,
    options: {
      lookup: (
        host: string,
        options: { all: boolean },
        callback: (error: Error | null, addresses: unknown) => void,
      ) => void;
    },
    respond: (res: PassThrough) => void,
  ) => {
    const req = new EventEmitter() as EventEmitter & { end(): void; destroy(error?: Error): void };
    let dead = false;
    req.destroy = (error) => {
      if (dead) return;
      dead = true;
      if (error) req.emit('error', error);
      req.emit('close');
    };
    req.end = () =>
      queueMicrotask(() => {
        if (net.hang === 'dns') return;
        net.calls++;
        options.lookup('www.ozon.ru', { all: true }, (error: Error | null, addresses: unknown) => {
          if (error) {
            req.destroy(error);
            return;
          }
          net.pinned.push(addresses);
          const socket = Object.assign(new EventEmitter(), { remoteAddress: net.actual });
          req.emit('socket', socket);
          socket.emit('secureConnect');
          if (dead) return;
          if (net.hang === 'body') return;
          const res = Object.assign(new PassThrough(), {
            statusCode: net.status,
            headers: { 'content-encoding': net.encoding, location: net.location },
          });
          respond(res);
          res.end(net.body);
          res.on('end', () => req.destroy());
        });
      });
    return req;
  },
}));

import {
  loadBasketPage,
  loadPage,
  loadResource,
  MAX_BASKET_BODY_BYTES,
  MAX_BODY_BYTES,
} from '../src/http.ts';

beforeEach(() => {
  dns.addresses = [{ address: '1.1.1.1', family: 4 }];
  Object.assign(net, {
    actual: '1.1.1.1',
    body: Buffer.from('ok'),
    encoding: undefined,
    status: 200,
    location: undefined,
    calls: 0,
    pinned: [],
    hang: '',
  });
});
afterEach(() => vi.useRealTimers());
describe('адрес соединения, redirects и потоковые ограничения', () => {
  it.each([
    ['dns', 3000],
    ['body', 8000],
  ] as const)('timeout %s прерывает запрос', async (hang, time) => {
    vi.useFakeTimers();
    net.hang = hang;
    const rejected = expect(
      loadPage(new URL('https://www.ozon.ru/product/123/'), new AbortController().signal),
    ).rejects.toThrow();
    await vi.advanceTimersByTimeAsync(time);
    await rejected;
  });
  it('DNS закреплён: lookup возвращает только выбранный публичный адрес', async () => {
    const page = await loadPage(
      new URL('https://www.ozon.ru/product/123/'),
      AbortSignal.timeout(1000),
    );
    expect(page.body).toBe('ok');
    expect(net.pinned).toEqual([[{ address: '1.1.1.1', family: 4 }]]);
  });
  it('DNS rebinding/подмена адреса соединения отклоняется', async () => {
    net.actual = '127.0.0.1';
    await expect(
      loadPage(new URL('https://www.ozon.ru/product/123/'), AbortSignal.timeout(1000)),
    ).rejects.toMatchObject({ code: 'source_unavailable' });
  });
  it('смешанный публичный/приватный DNS не открывает соединение', async () => {
    dns.addresses.push({ address: '10.0.0.1', family: 4 });
    await expect(
      loadPage(new URL('https://www.ozon.ru/product/123/'), AbortSignal.timeout(1000)),
    ).rejects.toThrow();
    expect(net.pinned).toEqual([]);
  });
  it.each(['https://127.0.0.1/', 'https://evil.example/', 'https://market.yandex.ru/card/a/123'])(
    'redirect %s не загружается',
    async (location) => {
      net.status = 302;
      net.location = location;
      await expect(
        loadPage(new URL('https://www.ozon.ru/product/123/'), AbortSignal.timeout(1000)),
      ).rejects.toThrow();
      expect(net.calls).toBe(1);
    },
  );
  it('цикл ограничен тремя redirects', async () => {
    net.status = 302;
    net.location = '/product/123/';
    await expect(
      loadPage(new URL('https://www.ozon.ru/product/123/'), AbortSignal.timeout(1000)),
    ).rejects.toThrow();
    expect(net.calls).toBe(4);
  });
  it('gzip bomb обрывается по распакованному размеру', async () => {
    net.encoding = 'gzip';
    net.body = gzipSync(Buffer.alloc(MAX_BODY_BYTES + 1));
    await expect(
      loadPage(new URL('https://www.ozon.ru/product/123/'), AbortSignal.timeout(1000)),
    ).rejects.toThrow();
  });
  it('CDN принимает только явный allowlist ресурсов', async () => {
    await expect(
      loadResource(new URL('https://basket-99.wbbasket.ru/file'), AbortSignal.timeout(1000)),
    ).rejects.toThrow();
    expect(net.calls).toBe(0);
  });
  const basketApi = new URL(
    'https://wbx-api-gateway.wildberries.ru/share-basket/api/v1/basket/PublicExample',
  );
  it('API корзины закрепляет IP, не расширяя allowlist обычных страниц/CDN', async () => {
    expect((await loadBasketPage(basketApi, AbortSignal.timeout(1000))).body).toBe('ok');
    expect(net.pinned).toEqual([[{ address: '1.1.1.1', family: 4 }]]);
    await expect(loadPage(basketApi, AbortSignal.timeout(1000))).rejects.toThrow();
    await expect(loadResource(basketApi, AbortSignal.timeout(1000))).rejects.toThrow();
    expect(net.calls).toBe(1);
  });
  it.each([
    'https://127.0.0.1/share-basket/api/v1/basket/PublicExample',
    'https://wbx-api-gateway.wildberries.ru.evil.test/share-basket/api/v1/basket/PublicExample',
    'https://wbx-api-gateway.wildberries.ru/share-basket/api/v1/basket/PublicExample?redirect=evil',
    'https://wbx-api-gateway.wildberries.ru/other',
  ])('не загружает запрещённый endpoint корзины: %s', async (url) => {
    await expect(loadBasketPage(new URL(url), AbortSignal.timeout(1000))).rejects.toThrow();
    expect(net.calls).toBe(0);
  });
  it('redirect API корзины не может незаметно сменить shareId', async () => {
    net.status = 302;
    net.location = '/share-basket/api/v1/basket/other';
    await expect(loadBasketPage(basketApi, AbortSignal.timeout(1000))).rejects.toThrow();
    expect(net.calls).toBe(1);
  });
  it('для корзины действуют DNS/фактический IP и предел распакованного тела 1 МиБ', async () => {
    net.actual = '127.0.0.1';
    await expect(loadBasketPage(basketApi, AbortSignal.timeout(1000))).rejects.toThrow();
    net.actual = '1.1.1.1';
    net.encoding = 'gzip';
    net.body = gzipSync(Buffer.alloc(MAX_BASKET_BODY_BYTES + 1));
    await expect(loadBasketPage(basketApi, AbortSignal.timeout(1000))).rejects.toThrow();
  });
});
