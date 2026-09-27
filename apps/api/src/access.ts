import { ACCESS_CACHE_CONTROL, type AccessDto } from '@tema/contracts';
import type { Database } from '@tema/db';
import { type Access, resolveAccess } from '@tema/domain';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { requireUser } from './auth.ts';
import { loadPaywall, paymentRequiredBody } from './paywall.ts';

// Доступ к каталогу (§8.1, §6.2 «Правила paywall»). Один источник истины — access_until из
// @tema/domain; здесь только чтение данных пользователя и проверка на маршрутах.
//
// Этап 1: источник доступа — только триал (`users.trial_*`), подписки добавит этап 5.1
// (передать их в `resolveAccess` через `subscriptions`). Кэш `access:{uid}` в Valkey с TTL 60 с
// (§6.4) — вместе с событиями, которые его сбрасывают (этапы 4.3 и 5): до них чтение по PK.

export interface UserAccess extends Access {
  readonly trialStartedAt: Date | null;
  readonly trialEndsAt: Date | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    /** Заполняется хуком доступа на маршрутах с `requiresAccess`; иначе — `null`. */
    access: UserAccess | null;
  }
}

/** Доступ пользователя на момент `now`. `null` — пользователя нет (удалён между запросами). */
export async function loadAccess(
  db: Database,
  userId: string,
  now: Date,
): Promise<UserAccess | null> {
  const user = await db
    .selectFrom('users')
    .select(['trial_started_at', 'trial_ends_at'])
    .where('id', '=', userId)
    .executeTakeFirst();
  if (user === undefined) return null;
  return {
    ...resolveAccess({ trialEndsAt: user.trial_ends_at }, now),
    trialStartedAt: user.trial_started_at,
    trialEndsAt: user.trial_ends_at,
  };
}

/** Поле `access` bootstrap (§6.1 п. 2). */
export function accessDto(access: UserAccess): AccessDto {
  return {
    state: access.state,
    until: access.until?.toISOString() ?? null,
    trial:
      access.trialStartedAt !== null && access.trialEndsAt !== null
        ? {
            started_at: access.trialStartedAt.toISOString(),
            ends_at: access.trialEndsAt.toISOString(),
          }
        : null,
  };
}

export interface AccessHookDeps {
  readonly db: Database;
  readonly now: () => Date;
}

/**
 * Хук маршрутов с `requiresAccess` (после Bearer-хука). Проверка — только на сервере
 * (правило paywall 1). Ответ любого исхода — `Cache-Control: private, no-store` (правило 3).
 * Нет доступа — 402 с данными шторки оплаты (правило 5), обработчик не вызывается.
 */
export function createAccessHook(deps: AccessHookDeps) {
  // Ранний ответ из async-хука Fastify — `return reply.send(…)`: цепочка хуков и обработчик
  // дальше не выполняются.
  return async (
    request: FastifyRequest,
    reply: FastifyReply,
  ): Promise<FastifyReply | undefined> => {
    const user = requireUser(request);
    reply.header('cache-control', ACCESS_CACHE_CONTROL);
    const access = await loadAccess(deps.db, user.id, deps.now());
    if (access?.hasAccess) {
      request.access = access;
      return undefined;
    }
    const paywall = await loadPaywall(deps.db, user.id);
    return reply.code(402).send(paymentRequiredBody(paywall));
  };
}
