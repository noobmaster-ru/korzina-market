import { z } from 'zod';
import { productCardSchema } from './catalog.ts';
import { uuidSchema } from './common.ts';
import { sessionErrorResponses } from './errors.ts';
import { cursorSchema, pageQuerySchema } from './pagination.ts';
import { defineRoute } from './route.ts';
export const linkFailureSchema = z.enum([
  'invalid_url',
  'unsupported_url',
  'source_unavailable',
  'title_not_found',
  'busy',
  'rate_limited',
  'expired',
  'catalog_changed',
]);
export type LinkFailure = z.infer<typeof linkFailureSchema>;
export const linkSourceSchema = z.object({
  marketplace: z.enum(['wildberries', 'ozon', 'yandex-market']),
  product_id: z.string().max(24),
  canonical_url: z.string().max(2048),
  title: z.string().max(300),
});
const pending = z.object({
  status: z.literal('pending'),
  canonical_url: z.string().max(2048).optional(),
  search_id: uuidSchema,
  retry_after_ms: z.literal(2000),
  phase: z.enum(['fetching', 'matching']),
});
const failed = z.object({
  status: z.literal('failed'),
  code: linkFailureSchema,
  canonical_url: z.string().max(2048).optional(),
});
export const linkStartSchema = z.union([
  pending,
  z.object({ status: z.literal('ready'), search_id: uuidSchema }),
  failed,
]);
export type LinkSearchStart = z.infer<typeof linkStartSchema>;
export const linkResultSchema = z.discriminatedUnion('status', [
  pending,
  failed,
  z.object({
    status: z.literal('ready'),
    search_id: uuidSchema,
    source: linkSourceSchema,
    catalog_version: z.int(),
    ranking_version: z.string().max(32),
    items: z.array(productCardSchema).max(30),
    next_cursor: cursorSchema.nullable(),
  }),
]);
export type LinkSearchResult = z.infer<typeof linkResultSchema>;
export const linkSearchStartRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/search/by-link',
  auth: 'session',
  requiresAccess: false,
  schema: {
    // Имя url сохраняет совместимость: принимается также артикул WB (PLAN §6.5.1).
    body: z.object({ url: z.string().min(1).max(2048) }),
    response: {
      ...sessionErrorResponses,
      200: linkStartSchema,
      202: linkStartSchema,
      400: z.union([failed, sessionErrorResponses[400]]),
      429: z.union([failed, sessionErrorResponses[429]]),
      503: failed,
    },
  },
});
export const linkSearchResultRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/search/by-link/:search_id',
  auth: 'session',
  requiresAccess: false,
  schema: {
    params: z.object({ search_id: uuidSchema }),
    querystring: pageQuerySchema,
    response: {
      404: sessionErrorResponses[400],
      200: linkResultSchema,
      410: failed,
      409: failed,
      503: failed,
      ...sessionErrorResponses,
    },
  },
});
