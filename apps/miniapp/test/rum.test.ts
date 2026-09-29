import { RUM_PLATFORMS } from '@tema/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Metric } from 'web-vitals';
import type { ApiClient, RequestOptions } from '../src/api/client.ts';
import { RUM_PATH, rumPlatform, startRum } from '../src/rum.ts';

// RUM (§5.3): web-vitals → POST /api/v1/rum по клиенту Telegram. Первый отчёт — с LCP (FCP и TTFB
// к нему уже есть), второй — INP и CLS при уходе со страницы.

type Report = (metric: Metric) => void;

function fakeVitals() {
  const callbacks = new Map<string, Report>();
  // Колбэк у каждой функции web-vitals — со своим типом метрики; `never` принимает любой.
  const on = (name: string) => (callback: (metric: never) => void) =>
    void callbacks.set(name, callback as Report);
  const vitals = {
    onCLS: on('CLS'),
    onFCP: on('FCP'),
    onINP: on('INP'),
    onLCP: on('LCP'),
    onTTFB: on('TTFB'),
  };
  const emit = (name: Metric['name'], value: number) =>
    callbacks.get(name)?.({ name, value } as Metric);
  return { load: async () => vitals, emit };
}

function fakeApi() {
  const sent: Array<{ path: string; options: RequestOptions }> = [];
  const api: ApiClient = {
    bootstrap: vi.fn(),
    request: async <T>(path: string, options: RequestOptions = {}) => {
      sent.push({ path, options });
      return { ok: true } as T;
    },
  };
  return { api, sent };
}

function hide() {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

describe('rumPlatform', () => {
  it('клиенты из контракта — как есть, остальные — other', () => {
    for (const platform of RUM_PLATFORMS) expect(rumPlatform(platform)).toBe(platform);
    for (const client of ['android_x', 'web', 'unknown', undefined]) {
      expect(rumPlatform(client)).toBe('other');
    }
  });
});

describe('startRum', () => {
  it('FCP, TTFB и LCP — одним отчётом, как только LCP окончателен', async () => {
    const { api, sent } = fakeApi();
    const vitals = fakeVitals();
    await startRum({ api, client: 'ios', loadVitals: vitals.load });

    vitals.emit('TTFB', 210);
    vitals.emit('FCP', 640);
    expect(sent).toEqual([]);
    vitals.emit('LCP', 1480);

    expect(sent).toEqual([
      {
        path: RUM_PATH,
        options: {
          method: 'POST',
          keepalive: true,
          body: {
            platform: 'ios',
            metrics: [
              { name: 'TTFB', value: 210 },
              { name: 'FCP', value: 640 },
              { name: 'LCP', value: 1480 },
            ],
          },
        },
      },
    ]);
  });

  it('INP и CLS — при уходе со страницы; пустой очереди отчёт не нужен', async () => {
    const { api, sent } = fakeApi();
    const vitals = fakeVitals();
    await startRum({ api, client: 'android_x', loadVitals: vitals.load });

    vitals.emit('LCP', 900);
    vitals.emit('INP', 96);
    vitals.emit('CLS', 0.01);
    hide();
    hide();

    expect(sent.map(({ options }) => options.body)).toEqual([
      { platform: 'other', metrics: [{ name: 'LCP', value: 900 }] },
      {
        platform: 'other',
        metrics: [
          { name: 'INP', value: 96 },
          { name: 'CLS', value: 0.01 },
        ],
      },
    ]);
  });

  it('сбой отчёта и загрузки пакета — без ошибок на странице', async () => {
    const api: ApiClient = {
      bootstrap: vi.fn(),
      request: () => Promise.reject(new Error('сеть')),
    };
    const vitals = fakeVitals();
    await startRum({ api, client: 'ios', loadVitals: vitals.load });
    expect(() => vitals.emit('LCP', 1)).not.toThrow();

    await expect(
      startRum({ api, client: 'ios', loadVitals: () => Promise.reject(new Error('чанк')) }),
    ).resolves.toBeUndefined();
  });
});
