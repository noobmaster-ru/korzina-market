import { z } from 'zod';
import { productCardSchema } from './catalog.ts';
import { uuidSchema } from './common.ts';
import { sessionErrorResponses } from './errors.ts';
import { linkSourceSchema } from './marketplace.ts';
import { defineRoute } from './route.ts';

export const basketFailureSchema = z.enum([
  'invalid_url',
  'unsupported_url',
  'source_unavailable',
  'basket_not_found',
  'basket_too_large',
  'invalid_basket',
  'busy',
  'rate_limited',
  'expired',
  'catalog_changed',
]);
export type BasketFailure = z.infer<typeof basketFailureSchema>;
const failed = z.object({ status: z.literal('failed'), code: basketFailureSchema });
const pending = z.object({
  status: z.literal('pending'),
  search_id: uuidSchema,
  phase: z.enum(['fetching', 'matching']),
  completed: z.int().min(0).max(50),
  total: z.int().min(0).max(50).nullable(),
  retry_after_ms: z.literal(2000),
});
export const basketStartSchema = z.union([
  pending,
  failed,
  z.object({ status: z.literal('ready'), search_id: uuidSchema }),
]);
export type BasketSearchStart = z.infer<typeof basketStartSchema>;
export const basketResultSchema = z.discriminatedUnion('status', [
  pending,
  failed,
  z.object({
    status: z.literal('ready'),
    search_id: uuidSchema,
    catalog_version: z.int(),
    ranking_version: z.string().max(32),
    items: z
      .array(
        z.object({
          line_id: z.string().max(2),
          product_id: z.string().max(24),
          variant_id: z.string().max(24),
          quantity: z.int().min(1).max(999),
          source: linkSourceSchema.optional(),
          candidates: z.array(productCardSchema).max(5),
          selected: uuidSchema.nullable(),
          code: z.enum(['source_unavailable', 'title_not_found', 'matching_failed']).optional(),
        }),
      )
      .max(50),
  }),
]);
export type BasketSearchResult = z.infer<typeof basketResultSchema>;
export const basketSearchStartRoute = defineRoute({
  method: 'POST',
  path: '/api/v1/search/by-basket',
  auth: 'session',
  requiresAccess: false,
  schema: {
    body: z.object({ url: z.string().min(1).max(2048) }),
    response: {
      ...sessionErrorResponses,
      200: basketStartSchema,
      202: basketStartSchema,
      400: z.union([failed, sessionErrorResponses[400]]),
      429: z.union([failed, sessionErrorResponses[429]]),
      503: failed,
    },
  },
});
export const basketSearchResultRoute = defineRoute({
  method: 'GET',
  path: '/api/v1/search/by-basket/:search_id',
  auth: 'session',
  requiresAccess: false,
  schema: {
    params: z.object({ search_id: uuidSchema }),
    response: {
      ...sessionErrorResponses,
      200: basketResultSchema,
      404: sessionErrorResponses[400],
      410: failed,
      409: failed,
      503: failed,
    },
  },
});
