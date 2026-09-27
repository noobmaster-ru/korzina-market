import { z } from 'zod';
import {
  accessStateSchema,
  currencySchema,
  idParamsSchema,
  isoDateTimeSchema,
  platformSchema,
  uuidSchema,
} from '../common.ts';
import { defineRoute } from '../route.ts';
import {
  ADMIN_ONLY,
  adminErrorResponses,
  adminListQuerySchema,
  adminListResponseSchema,
  adminSearchSchema,
} from './common.ts';

// Пользователи (§11): поиск по tg id или username, только чтение. Статус доступа виден сейчас;
// платежи и согласия появятся на этапе 5, ручные действия (продлить, вернуть) — там же.
// Журнал аудита — только чтение. Только роль admin [уточнить].

export const adminUserSchema = z.object({
  id: uuidSchema,
  platform: platformSchema,
  /** Telegram id (`user_identities.external_id`). */
  external_id: z.int(),
  username: z.string().nullable(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  currency: currencySchema,
  /** Email для чека (§8.3) — появляется на этапе 5. */
  email: z.string().nullable(),
  /** Посчитано `resolveAccess` на момент запроса (а не кэш `users.access_state`). */
  access_state: accessStateSchema,
  access_until: isoDateTimeSchema.nullable(),
  trial_started_at: isoDateTimeSchema.nullable(),
  trial_ends_at: isoDateTimeSchema.nullable(),
  bot_started_at: isoDateTimeSchema.nullable(),
  bot_blocked_at: isoDateTimeSchema.nullable(),
  created_at: isoDateTimeSchema,
  last_seen_at: isoDateTimeSchema,
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUserListQuerySchema = adminListQuerySchema(
  ['created_at', 'last_seen_at'],
  'created_at',
  {
    /** Число — Telegram id; иначе username (с «@» или без, без учёта регистра). */
    q: adminSearchSchema,
  },
);

export const adminAuditEntrySchema = z.object({
  id: uuidSchema,
  /** `null` — действие системы (воркер, импорт). */
  actor: z.object({ id: uuidSchema, email: z.string() }).nullable(),
  action: z.string(),
  entity: z.string(),
  entity_id: z.string().nullable(),
  diff: z.unknown().nullable(),
  ip: z.string().nullable(),
  created_at: isoDateTimeSchema,
});
export type AdminAuditEntry = z.infer<typeof adminAuditEntrySchema>;

export const adminAuditListQuerySchema = adminListQuerySchema(['created_at'], 'created_at', {
  entity: z.string().max(100).optional(),
  entity_id: z.string().max(100).optional(),
  actor_id: uuidSchema.optional(),
});

const R = { auth: 'admin', adminRoles: ADMIN_ONLY, requiresAccess: false } as const;
const E = adminErrorResponses;

export const adminUserListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/users',
  schema: {
    querystring: adminUserListQuerySchema,
    response: { 200: adminListResponseSchema(adminUserSchema), ...E },
  },
});
export const adminUserGetRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/users/:id',
  schema: { params: idParamsSchema, response: { 200: adminUserSchema, ...E } },
});

export const adminAuditListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/audit',
  schema: {
    querystring: adminAuditListQuerySchema,
    response: { 200: adminListResponseSchema(adminAuditEntrySchema), ...E },
  },
});
