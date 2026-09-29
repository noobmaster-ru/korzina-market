import {
  type AdminBotBanner,
  type AdminBotText,
  adminBotBannerImageDeleteRoute,
  adminBotBannerImageRoute,
  adminBotBannerListRoute,
  adminBotTextListRoute,
  adminBotTextResetRoute,
  adminBotTextUpdateRoute,
} from '@tema/contracts';
import { type BotAsset, type BotText, type DB, JOB_QUEUES } from '@tema/db';
import type { ImgproxySigner } from '@tema/storage';
import {
  BOT_BANNER_KEYS,
  BOT_BANNERS,
  BOT_PLACEHOLDERS,
  BOT_TEXT_KEYS,
  type BotBannerKey,
  type BotTextKey,
  botTextSpec,
  isBotBannerKey,
  isBotTextKey,
  validateBotText,
} from '@tema/telegram';
import type { Kysely } from 'kysely';
import { writeAudit } from '../catalog/writer-support.ts';
import { ApiError } from '../errors.ts';
import type { AdminContext, AdminRouteModule } from './context.ts';
import { AdminApiError } from './errors.ts';
import { actorOf } from './guard.ts';
import { iso } from './list.ts';

// Тексты и баннеры бота в админке (PLAN §7.1, §11, §12.8; этап 4.2). Реестр ключей и тексты по
// умолчанию — @tema/telegram (bot-texts.ts); в `bot_texts` — только правки: текст, равный
// тексту по умолчанию, правкой не хранится, «Сбросить» удаляет правку. Проверка перед записью —
// та же `validateBotText`, по которой worker собирает сообщения: разметка Telegram, плейсхолдеры,
// лимит длины с самыми длинными значениями. Каждая правка — в `audit_log`.
//
// Правка текста профиля (описание, кнопка меню, подписи команд) ставит `bot.profile_sync` в той же
// транзакции: worker обновит профиль бота в Telegram (этап 4.1).
//
// Баннеры — как картинка плитки: загрузка админки в S3 → `bot_assets.upload_key` и задача
// images.process в одной транзакции → worker пишет `s3_key` и сбрасывает кэш `file_id`.
// Бот и Mini App не читают эти таблицы через кэш каталога: версию каталога правки не меняют.

/** `audit_log.entity`. */
export const BOT_TEXTS_AUDIT_ENTITY = 'bot_texts';
export const BOT_ASSETS_AUDIT_ENTITY = 'bot_assets';

/**
 * Превью баннера в админке: пресет `supplier-hero` — по высоте 68 px, пропорции сохранены
 * (§5.4). Отдельного пресета не заводим: в Telegram баннер уходит оригиналом из S3.
 */
const BANNER_PREVIEW_PRESET = 'supplier-hero';

function textDto(
  key: BotTextKey,
  row: Pick<BotText, 'body' | 'updated_at'> | undefined,
): AdminBotText {
  const spec = botTextSpec(key);
  return {
    key,
    group: spec.group,
    title: spec.title,
    format: spec.format,
    max_length: spec.maxLength,
    placeholders: spec.placeholders.map((name) => ({
      name,
      description: BOT_PLACEHOLDERS[name].description,
    })),
    banner: spec.banner ?? null,
    body: row?.body ?? spec.default,
    default_body: spec.default,
    is_default: row === undefined,
    updated_at: row === undefined ? null : iso(row.updated_at),
  };
}

function bannerDto(imgproxy: ImgproxySigner, key: BotBannerKey, row: BotAsset): AdminBotBanner {
  return {
    key,
    title: BOT_BANNERS[key].title,
    aspect: BOT_BANNERS[key].aspect,
    image: row.s3_key === null ? null : imgproxy.sources(row.s3_key, BANNER_PREVIEW_PRESET),
    width: row.width,
    height: row.height,
    image_pending: row.upload_key !== null,
    updated_at: iso(row.updated_at),
  };
}

function textKeyOf(key: string): BotTextKey {
  if (!isBotTextKey(key)) throw new ApiError('not_found', `Текста бота ${key} нет`);
  return key;
}

function bannerKeyOf(key: string): BotBannerKey {
  if (!isBotBannerKey(key)) throw new ApiError('not_found', `Баннера ${key} нет`);
  return key;
}

/** Профиль бота в Telegram меняется только через worker: ставим синхронизацию в транзакции правки. */
async function syncProfileIfNeeded(
  jobs: AdminContext['jobs'],
  trx: Kysely<DB>,
  key: BotTextKey,
): Promise<void> {
  // `null` — задача уже ждёт в очереди (политика `stately`): она прочитает и эту правку.
  if (botTextSpec(key).group === 'profile') await jobs.send(trx, JOB_QUEUES.botProfileSync, {});
}

async function lockBanner(trx: Kysely<DB>, key: BotBannerKey): Promise<BotAsset> {
  const row = await trx
    .selectFrom('bot_assets')
    .selectAll()
    .where('key', '=', key)
    .forUpdate()
    .executeTakeFirst();
  // Строки слотов вставляет миграция 20260929110000; нет строки — слот из будущей миграции.
  if (row === undefined) throw new ApiError('not_found', `Баннера ${key} нет в БД`);
  return row;
}

export const adminBotRoutes: AdminRouteModule = (app, ctx) => {
  const { db, imgproxy, jobs } = ctx;

  app.route({
    ...ctx.route(adminBotTextListRoute),
    handler: async () => {
      const rows = await db.selectFrom('bot_texts').select(['key', 'body', 'updated_at']).execute();
      const edits = new Map(rows.map((row) => [row.key, row]));
      return { items: BOT_TEXT_KEYS.map((key) => textDto(key, edits.get(key))) };
    },
  });

  app.route({
    ...ctx.route(adminBotTextUpdateRoute),
    handler: async (request) => {
      const key = textKeyOf(request.params.key);
      const body = request.body.body;
      const problems = validateBotText(key, body);
      if (problems.length > 0) {
        throw new AdminApiError('bad_request', 'Текст не прошёл проверку', {
          body: problems.map((problem) => problem.message).join('; '),
        });
      }
      const spec = botTextSpec(key);
      return db.transaction().execute(async (trx) => {
        const before = await trx
          .selectFrom('bot_texts')
          .select(['body', 'updated_at'])
          .where('key', '=', key)
          .forUpdate()
          .executeTakeFirst();
        const current = before?.body ?? spec.default;
        if (body === current) return textDto(key, before);
        let after: Pick<BotText, 'body' | 'updated_at'> | undefined;
        if (body === spec.default) {
          await trx.deleteFrom('bot_texts').where('key', '=', key).execute();
        } else {
          after = await trx
            .insertInto('bot_texts')
            .values({ key, body })
            .onConflict((oc) =>
              oc.column('key').doUpdateSet((eb) => ({
                body: eb.ref('excluded.body'),
                updated_at: eb.fn('now'),
              })),
            )
            .returning(['body', 'updated_at'])
            .executeTakeFirstOrThrow();
        }
        await writeAudit(trx, actorOf(request), {
          action: 'update',
          entity: BOT_TEXTS_AUDIT_ENTITY,
          entityId: key,
          diff: { body: [current, body] },
        });
        await syncProfileIfNeeded(jobs, trx, key);
        return textDto(key, after);
      });
    },
  });

  app.route({
    ...ctx.route(adminBotTextResetRoute),
    handler: async (request) => {
      const key = textKeyOf(request.params.key);
      return db.transaction().execute(async (trx) => {
        const removed = await trx
          .deleteFrom('bot_texts')
          .where('key', '=', key)
          .returning('body')
          .executeTakeFirst();
        if (removed !== undefined) {
          await writeAudit(trx, actorOf(request), {
            action: 'reset',
            entity: BOT_TEXTS_AUDIT_ENTITY,
            entityId: key,
            diff: { body: [removed.body, botTextSpec(key).default] },
          });
          await syncProfileIfNeeded(jobs, trx, key);
        }
        return textDto(key, undefined);
      });
    },
  });

  app.route({
    ...ctx.route(adminBotBannerListRoute),
    handler: async () => {
      const rows = await db
        .selectFrom('bot_assets')
        .selectAll()
        .where('key', 'in', BOT_BANNER_KEYS)
        .execute();
      const byKey = new Map(rows.map((row) => [row.key, row]));
      return {
        items: BOT_BANNER_KEYS.flatMap((key) => {
          const row = byKey.get(key);
          return row === undefined ? [] : [bannerDto(imgproxy, key, row)];
        }),
      };
    },
  });

  app.route({
    ...ctx.route(adminBotBannerImageRoute),
    handler: async (request, reply) => {
      const key = bannerKeyOf(request.params.key);
      // Формат ключа (`uploads/…`) проверила схема тела маршрута.
      const uploadKey = request.body.upload_key;
      await db.transaction().execute(async (trx) => {
        await lockBanner(trx, key);
        await trx
          .updateTable('bot_assets')
          .set({ upload_key: uploadKey })
          .where('key', '=', key)
          .execute();
        const id = await jobs.send(trx, JOB_QUEUES.imagesProcess, {
          target: 'bot_banner',
          banner: key,
          upload_key: uploadKey,
        });
        if (id === null) throw new Error('pg-boss не поставил задачу images.process');
        await writeAudit(trx, actorOf(request), {
          action: 'image_upload',
          entity: BOT_ASSETS_AUDIT_ENTITY,
          entityId: key,
          diff: { upload_key: uploadKey },
        });
      });
      return reply.code(202).send({ status: 'processing' as const });
    },
  });

  app.route({
    ...ctx.route(adminBotBannerImageDeleteRoute),
    handler: async (request) => {
      const key = bannerKeyOf(request.params.key);
      return db.transaction().execute(async (trx) => {
        const before = await lockBanner(trx, key);
        if (before.s3_key === null && before.upload_key === null) {
          return bannerDto(imgproxy, key, before);
        }
        const row = await trx
          .updateTable('bot_assets')
          .set({
            s3_key: null,
            width: null,
            height: null,
            upload_key: null,
            telegram_file_id: null,
            telegram_file_key: null,
          })
          .where('key', '=', key)
          .returningAll()
          .executeTakeFirstOrThrow();
        await writeAudit(trx, actorOf(request), {
          action: 'image_remove',
          entity: BOT_ASSETS_AUDIT_ENTITY,
          entityId: key,
          diff: { s3_key: [before.s3_key, null], upload_key: [before.upload_key, null] },
        });
        return bannerDto(imgproxy, key, row);
      });
    },
  });
};
