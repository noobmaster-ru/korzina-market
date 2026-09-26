import { z } from 'zod';
import { defineRoute } from './route.ts';

export const healthCheckStatusSchema = z.enum(['ok', 'fail']);

/**
 * `GET /api/health` — для healthcheck контейнера и внешнего uptime (этапы 0.6, 0.8).
 * 200 — все зависимости живы, 503 — хотя бы одна нет; тело одинаковое.
 */
export const healthResponseSchema = z.object({
  status: healthCheckStatusSchema,
  checks: z.object({
    postgres: healthCheckStatusSchema,
    valkey: healthCheckStatusSchema,
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const healthRoute = defineRoute({
  method: 'GET',
  path: '/api/health',
  auth: 'none',
  requiresAccess: false,
  schema: {
    response: {
      200: healthResponseSchema,
      503: healthResponseSchema,
    },
  },
});
