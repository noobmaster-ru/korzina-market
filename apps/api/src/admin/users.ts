import {
  type AdminAuditEntry,
  type AdminUser,
  adminAuditListRoute,
  adminUserGetRoute,
  adminUserListRoute,
} from '@tema/contracts';
import { type Database, loadSubscriptionSources, type SubscriptionSource } from '@tema/db';
import { resolveAccess } from '@tema/domain';
import { sql } from 'kysely';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { adminPageWindow, iso, isoOrNull, orderClause, prefixPattern } from './list.ts';

// Пользователи и журнал (PLAN §11): только чтение, только роль admin [уточнить].
// Поиск — по Telegram id или username. Доступ считается `resolveAccess` на момент запроса
// (тот же источник истины, что у API и бота, §8.1), а не берётся из кэша `users.access_state`.
// Доступ — с подписками (этап 5.1); платежи и согласия, ручные действия (продлить, вернуть) —
// этап 5.2.

/** Telegram id: только цифры (username в Telegram с цифры не начинается). */
const TELEGRAM_ID = /^\d{1,19}$/;

/**
 * Пользователь с одной identity: Telegram, а при заделе под MAX (§4.1) — первая по времени.
 * LATERAL, чтобы у пользователя с несколькими платформами была одна строка списка.
 */
function usersQuery(db: Database) {
  return db.selectFrom('users as u').innerJoinLateral(
    (eb) =>
      eb
        .selectFrom('user_identities as i')
        .select([
          'i.platform',
          'i.external_id',
          'i.username',
          'i.first_name',
          'i.last_name',
          'i.bot_started_at',
          'i.bot_blocked_at',
        ])
        .whereRef('i.user_id', '=', 'u.id')
        .orderBy(sql`i.platform = 'telegram'`, 'desc')
        .orderBy('i.created_at')
        .limit(1)
        .as('ident'),
    (join) => join.onTrue(),
  );
}

const USER_SELECT = [
  'u.id',
  'u.currency',
  'u.email',
  'u.trial_started_at',
  'u.trial_ends_at',
  'u.created_at',
  'u.last_seen_at',
  'ident.platform',
  'ident.external_id',
  'ident.username',
  'ident.first_name',
  'ident.last_name',
  'ident.bot_started_at',
  'ident.bot_blocked_at',
] as const;

interface UserRow {
  readonly id: string;
  readonly currency: AdminUser['currency'];
  readonly email: string | null;
  readonly trial_started_at: Date | null;
  readonly trial_ends_at: Date | null;
  readonly created_at: Date;
  readonly last_seen_at: Date;
  readonly platform: AdminUser['platform'];
  readonly external_id: number;
  readonly username: string | null;
  readonly first_name: string | null;
  readonly last_name: string | null;
  readonly bot_started_at: Date | null;
  readonly bot_blocked_at: Date | null;
}

function userDto(row: UserRow, subscriptions: readonly SubscriptionSource[], now: Date): AdminUser {
  const access = resolveAccess({ trialEndsAt: row.trial_ends_at, subscriptions }, now);
  return {
    id: row.id,
    platform: row.platform,
    external_id: row.external_id,
    username: row.username,
    first_name: row.first_name,
    last_name: row.last_name,
    currency: row.currency,
    email: row.email,
    access_state: access.state,
    access_until: isoOrNull(access.until),
    trial_started_at: isoOrNull(row.trial_started_at),
    trial_ends_at: isoOrNull(row.trial_ends_at),
    bot_started_at: isoOrNull(row.bot_started_at),
    bot_blocked_at: isoOrNull(row.bot_blocked_at),
    created_at: iso(row.created_at),
    last_seen_at: iso(row.last_seen_at),
  };
}

export const adminUserRoutes: AdminRouteModule = (app, ctx) => {
  const { db, now } = ctx;

  app.route({
    ...ctx.route(adminUserListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const q = query.q;
      // Поиск по любой identity пользователя: число — Telegram id, иначе начало username.
      const base = usersQuery(db).$if(q !== undefined, (qb) =>
        qb.where(({ exists, selectFrom }) =>
          exists(
            selectFrom('user_identities as m')
              .select('m.user_id')
              .whereRef('m.user_id', '=', 'u.id')
              .$if(TELEGRAM_ID.test(q ?? ''), (sub) =>
                sub.where('m.platform', '=', 'telegram').where('m.external_id', '=', Number(q)),
              )
              .$if(!TELEGRAM_ID.test(q ?? ''), (sub) =>
                sub.where(
                  sql<boolean>`lower(m.username) LIKE ${prefixPattern((q ?? '').replace(/^@/, ''))}`,
                ),
              ),
          ),
        ),
      );
      const [counted, rows] = await Promise.all([
        base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
        base
          .select(USER_SELECT)
          .orderBy(orderClause(`u.${query._sort}`, query._order, 'u.id'))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      const at = now();
      const subscriptions = await loadSubscriptionSources(
        db,
        rows.map((row) => row.id),
      );
      return {
        items: rows.map((row) => userDto(row, subscriptions.get(row.id) ?? [], at)),
        total: Number(counted.total),
      };
    },
  });

  app.route({
    ...ctx.route(adminUserGetRoute),
    handler: async (request) => {
      const row = await usersQuery(db)
        .select(USER_SELECT)
        .where('u.id', '=', request.params.id)
        .executeTakeFirst();
      if (row === undefined) {
        throw new ApiError('not_found', `Пользователь ${request.params.id} не найден`);
      }
      const subscriptions = await loadSubscriptionSources(db, [row.id]);
      return userDto(row, subscriptions.get(row.id) ?? [], now());
    },
  });

  // Журнал правок (§11): кто, что, когда, с какого IP. Только чтение (append-only в БД).
  app.route({
    ...ctx.route(adminAuditListRoute),
    handler: async (request) => {
      const query = request.query;
      const { offset, limit } = adminPageWindow(query);
      const base = db
        .selectFrom('audit_log as a')
        .leftJoin('admin_users as au', 'au.id', 'a.actor_id')
        .$if(query.entity !== undefined, (qb) => qb.where('a.entity', '=', query.entity ?? ''))
        .$if(query.entity_id !== undefined, (qb) =>
          qb.where('a.entity_id', '=', query.entity_id ?? ''),
        )
        .$if(query.actor_id !== undefined, (qb) =>
          qb.where('a.actor_id', '=', query.actor_id ?? ''),
        );
      const [counted, rows] = await Promise.all([
        base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
        base
          .select([
            'a.id',
            'a.actor_id',
            'au.email as actor_email',
            'a.action',
            'a.entity',
            'a.entity_id',
            'a.diff',
            // inet → текст без маски (/32 у одиночного адреса pg не пишет, но на всякий случай).
            sql<string | null>`host(a.ip)`.as('ip'),
            'a.created_at',
          ])
          .orderBy(orderClause(`a.${query._sort}`, query._order, 'a.id'))
          .offset(offset)
          .limit(limit)
          .execute(),
      ]);
      const items: AdminAuditEntry[] = rows.map((row) => ({
        id: row.id,
        actor: row.actor_id === null ? null : { id: row.actor_id, email: row.actor_email ?? '' },
        action: row.action,
        entity: row.entity,
        entity_id: row.entity_id,
        diff: row.diff,
        ip: row.ip,
        created_at: iso(row.created_at),
      }));
      return { items, total: Number(counted.total) };
    },
  });
};
