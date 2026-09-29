import type { RumBody, RumPlatform } from '@tema/contracts';
import type { Metric } from 'web-vitals';
import type { ApiClient } from './api/client.ts';

// RUM (PLAN §5.3): web-vitals с устройства → POST /api/v1/rum → Prometheus по клиенту Telegram.
// Пакет web-vitals — ленивым чанком, когда старт уже прошёл: его наблюдатели (PerformanceObserver
// с buffered) подхватывают и то, что случилось до загрузки. Отчётов два: FCP, TTFB и LCP — как
// только LCP окончателен (первое касание или уход со страницы), INP и CLS — при уходе.
// Рантайм @tema/contracts сюда не тянем (zod), только типы.

export const RUM_PATH = '/api/v1/rum';

/** Клиенты Telegram из контракта (сверяет test/rum.test.ts); прочие — `other`. */
const PLATFORMS: readonly RumPlatform[] = [
  'android',
  'ios',
  'tdesktop',
  'macos',
  'weba',
  'webk',
  'unigram',
];

export function rumPlatform(client: string | undefined): RumPlatform {
  return PLATFORMS.find((platform) => platform === client) ?? 'other';
}

export interface RumOptions {
  api: ApiClient;
  /** `tgWebAppPlatform` из launch params (PlatformInfo.client). */
  client: string | undefined;
  /** Для тестов — подменённый пакет. */
  loadVitals?: () => Promise<
    Pick<typeof import('web-vitals'), 'onCLS' | 'onFCP' | 'onINP' | 'onLCP' | 'onTTFB'>
  >;
}

/** Запускать после успешного bootstrap: отчёту нужна сессия, иначе он повторил бы старт. */
export function startRum({ api, client, loadVitals = () => import('web-vitals') }: RumOptions) {
  const platform = rumPlatform(client);
  let queue: RumBody['metrics'] = [];

  const flush = () => {
    if (queue.length === 0) return;
    const body: RumBody = { platform, metrics: queue };
    queue = [];
    // Отчёт — не повод для ошибки на экране: сбой просто теряет его.
    api.request(RUM_PATH, { method: 'POST', body, keepalive: true }).catch(() => undefined);
  };

  const report = ({ name, value }: Metric) => {
    queue.push({ name, value });
    if (name === 'LCP') flush();
  };

  return loadVitals()
    .then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
      onTTFB(report);
      onFCP(report);
      onLCP(report);
      onINP(report);
      onCLS(report);
      // После web-vitals: он досылает INP и CLS в своём обработчике того же события.
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flush();
      });
      addEventListener('pagehide', flush);
    })
    .catch(() => undefined);
}
