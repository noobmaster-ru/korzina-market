// RUM (PLAN §5.3): метрики скорости с устройств пользователей — web-vitals в Mini App →
// `POST /api/v1/rum` → гистограммы Prometheus в разрезе клиента Telegram (`tgWebAppPlatform`).
import { z } from 'zod';
import { okResponseSchema } from './common.ts';
import { sessionErrorResponses } from './errors.ts';
import { defineRoute } from './route.ts';

/** Метрики web-vitals: время — в миллисекундах, CLS — безразмерная. */
export const RUM_METRICS = ['FCP', 'LCP', 'INP', 'CLS', 'TTFB'] as const;
export const rumMetricNameSchema = z.enum(RUM_METRICS);
export type RumMetricName = z.infer<typeof rumMetricNameSchema>;

/**
 * Клиенты Telegram — значения `tgWebAppPlatform`. Остальные клиент шлёт как `other`: метка
 * Prometheus не должна принимать произвольные строки.
 */
export const RUM_PLATFORMS = [
  'android',
  'ios',
  'tdesktop',
  'macos',
  'weba',
  'webk',
  'unigram',
  'other',
] as const;
export const rumPlatformSchema = z.enum(RUM_PLATFORMS);
export type RumPlatform = z.infer<typeof rumPlatformSchema>;

/** Верхняя граница значения: 10 минут (и CLS далеко за разумным) — выше только мусор. */
const RUM_VALUE_MAX = 600_000;

export const rumBodySchema = z.object({
  platform: rumPlatformSchema,
  metrics: z
    .array(
      z.object({
        name: rumMetricNameSchema,
        value: z.number().nonnegative().max(RUM_VALUE_MAX),
      }),
    )
    .min(1)
    .max(RUM_METRICS.length),
});
export type RumBody = z.infer<typeof rumBodySchema>;

export const rumRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/rum',
  auth: 'session',
  requiresAccess: false,
  schema: {
    body: rumBodySchema,
    response: { 200: okResponseSchema, ...sessionErrorResponses },
  },
});
