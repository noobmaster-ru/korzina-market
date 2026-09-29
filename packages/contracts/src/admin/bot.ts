import { z } from 'zod';
import { isoDateTimeSchema } from '../common.ts';
import { imageSourcesSchema } from '../images.ts';
import { defineRoute } from '../route.ts';
import {
  adminErrorResponses,
  attachUploadBodySchema,
  CATALOG_ROLES,
  imageProcessingResponseSchema,
} from './common.ts';

// Тексты и баннеры бота в админке (PLAN §7.1, §11, §12.8; этап 4.2). Реестр ключей, лимиты,
// плейсхолдеры и тексты по умолчанию живут в @tema/telegram (bot-texts.ts) — API отдаёт их
// вместе с правками, админка своих копий не держит. Роли — как у FAQ приложения: это контент
// [уточнить] (матрицы ролей в §11 нет).

const botTextKeySchema = z
  .string()
  .regex(/^[a-z0-9]+([._][a-z0-9]+)*$/)
  .max(64);
const botBannerKeySchema = z
  .string()
  .regex(/^[a-z0-9]+$/)
  .max(16);

export const botTextKeyParamsSchema = z.object({ key: botTextKeySchema });
export const botBannerKeyParamsSchema = z.object({ key: botBannerKeySchema });

export const adminBotTextSchema = z.object({
  key: botTextKeySchema,
  /** Раздел страницы: сообщения, кнопки, профиль бота и команды. */
  group: z.enum(['messages', 'buttons', 'profile']),
  /** Где и когда используется текст. */
  title: z.string(),
  /** `html` — разметка Telegram, `plain` — как есть. */
  format: z.enum(['html', 'plain']),
  /** Лимит Telegram после подстановки плейсхолдеров. */
  max_length: z.int().positive(),
  placeholders: z.array(z.object({ name: z.string(), description: z.string() })),
  /** Слот баннера: сообщение уходит с фото, когда баннер загружен. */
  banner: botBannerKeySchema.nullable(),
  body: z.string(),
  default_body: z.string(),
  /** Правки нет — действует текст по умолчанию. */
  is_default: z.boolean(),
  /** Когда правили; `null` — текст по умолчанию. */
  updated_at: isoDateTimeSchema.nullable(),
});
export type AdminBotText = z.infer<typeof adminBotTextSchema>;

export const adminBotTextListResponseSchema = z.object({ items: z.array(adminBotTextSchema) });

/**
 * Новый текст. Проверки (разметка Telegram, плейсхолдеры, длина) — на сервере: ошибка — 400
 * `bad_request` с `fields.body`. Текст, равный тексту по умолчанию, правкой не хранится.
 */
export const adminBotTextUpdateSchema = z.object({ body: z.string().max(10_000) });

export const adminBotBannerSchema = z.object({
  key: botBannerKeySchema,
  /** К какому сообщению баннер. */
  title: z.string(),
  /** Пропорции (§12.8): 1:1 — 1080×1080, 16:9 — 1280×720. */
  aspect: z.enum(['1:1', '16:9']),
  /** Превью (пресет `supplier-hero`: по высоте 68, пропорции сохранены); `null` — баннера нет. */
  image: imageSourcesSchema.nullable(),
  width: z.int().positive().nullable(),
  height: z.int().positive().nullable(),
  /** Загрузка ждёт обработки (`images.process`): индикатор «Обрабатывается». */
  image_pending: z.boolean(),
  updated_at: isoDateTimeSchema,
});
export type AdminBotBanner = z.infer<typeof adminBotBannerSchema>;

export const adminBotBannerListResponseSchema = z.object({ items: z.array(adminBotBannerSchema) });

const R = { auth: 'admin', adminRoles: CATALOG_ROLES, requiresAccess: false } as const;
const E = adminErrorResponses;

export const adminBotTextListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/bot/texts',
  schema: { response: { 200: adminBotTextListResponseSchema, ...E } },
});
export const adminBotTextUpdateRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/bot/texts/:key',
  schema: {
    params: botTextKeyParamsSchema,
    body: adminBotTextUpdateSchema,
    response: { 200: adminBotTextSchema, ...E },
  },
});
/** Сбросить правку: снова действует текст по умолчанию. */
export const adminBotTextResetRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/bot/texts/:key',
  schema: { params: botTextKeyParamsSchema, response: { 200: adminBotTextSchema, ...E } },
});

export const adminBotBannerListRoute = defineRoute({
  ...R,
  method: 'GET',
  path: '/api/admin/v1/bot/banners',
  schema: { response: { 200: adminBotBannerListResponseSchema, ...E } },
});
export const adminBotBannerImageRoute = defineRoute({
  ...R,
  method: 'PUT',
  path: '/api/admin/v1/bot/banners/:key/image',
  schema: {
    params: botBannerKeyParamsSchema,
    body: attachUploadBodySchema,
    response: { 202: imageProcessingResponseSchema, ...E },
  },
});
export const adminBotBannerImageDeleteRoute = defineRoute({
  ...R,
  method: 'DELETE',
  path: '/api/admin/v1/bot/banners/:key/image',
  schema: { params: botBannerKeyParamsSchema, response: { 200: adminBotBannerSchema, ...E } },
});
