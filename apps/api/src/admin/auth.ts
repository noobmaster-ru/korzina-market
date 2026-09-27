import { adminLoginRoute, adminLogoutRoute, adminMeRoute } from '@tema/contracts';
import type { FastifyRequest } from 'fastify';
import { writeAudit } from '../catalog/writer-support.ts';
import { ApiError } from '../errors.ts';
import type { AdminRouteModule } from './context.ts';
import { actorOf, normalizeIp, requireAdmin } from './guard.ts';
import { createLoginLimiter } from './login-limiter.ts';
import { dummyPasswordHash, verifyPassword } from './password.ts';
import { clearSessionCookie, readSessionCookie, sessionCookie } from './session.ts';
import { openTotpSecret, verifyTotp } from './totp.ts';

// Вход в админку (PLAN §11): email + пароль (argon2) + TOTP. Любая ошибка — 401
// `invalid_credentials` без уточнения причины; причина — только в `audit_log` (виден роли admin).
// Перебор ограничивают счётчики в Valkey (login-limiter.ts): по паре (email, IP) и по IP —
// 429 с Retry-After; неудачи по email со всех адресов — только журнал на пороге.
// Пароль, код TOTP и cookie не логируются: тело запроса Fastify не пишет в лог, а поля
// `password`, `totp` и заголовки cookie вырезает redaction логгера (src/logger.ts).

/** Область журнала для входа и выхода (`audit_log.entity`). */
export const AUTH_AUDIT_ENTITY = 'admin_auth';

type LoginFailure = 'unknown_email' | 'inactive' | 'password' | 'totp' | 'totp_replay';

export const adminAuthRoutes: AdminRouteModule = (app, ctx) => {
  const { db, config, sessions, now } = ctx;
  const limiter = createLoginLimiter(ctx.valkey, config.login);

  async function fail(
    request: FastifyRequest,
    email: string,
    adminId: string | null,
    ip: string,
    reason: LoginFailure,
  ): Promise<never> {
    await writeAudit(
      db,
      { adminId, ip },
      {
        action: 'login_failed',
        entity: AUTH_AUDIT_ENTITY,
        entityId: adminId,
        diff: { reason },
      },
    );
    if (await limiter.failed(email)) {
      // Много неудач на один email с разных адресов: вход не блокируем (иначе админа можно
      // отключить извне), а сообщаем — журнал и предупреждение в лог для алерта (§13.4).
      // Email в лог не пишем: только id админа, если email его.
      const failures = config.login.alertFailuresPerEmail;
      await writeAudit(
        db,
        { adminId: null, ip },
        {
          action: 'login_failures_threshold',
          entity: AUTH_AUDIT_ENTITY,
          entityId: adminId,
          diff: { failures, window_s: config.login.windowSeconds },
        },
      );
      request.log.warn(
        { adminId, failures, windowSeconds: config.login.windowSeconds },
        'admin login: много неудачных входов на один email',
      );
    }
    throw new ApiError('invalid_credentials', 'Неверный email, пароль или код');
  }

  app.route({
    ...ctx.route(adminLoginRoute),
    handler: async (request, reply) => {
      const { email, password, totp } = request.body;
      const ip = normalizeIp(request.ip);

      const attempt = await limiter.attempt(email, ip);
      if (!attempt.allowed) {
        reply.header('retry-after', String(attempt.retryAfterSeconds));
        throw new ApiError('rate_limited', 'Слишком много попыток входа');
      }

      const admin = await db
        .selectFrom('admin_users')
        .select([
          'id',
          'email',
          'role',
          'is_active',
          'password_hash',
          'totp_secret',
          'totp_last_step',
        ])
        .where('email', '=', email)
        .executeTakeFirst();
      // Пароль проверяется всегда, даже для несуществующего email: время ответа одинаковое.
      const passwordOk = await verifyPassword(
        admin?.password_hash ?? (await dummyPasswordHash()),
        password,
      );
      if (admin === undefined) return fail(request, email, null, ip, 'unknown_email');
      if (!passwordOk) return fail(request, email, admin.id, ip, 'password');
      if (!admin.is_active) return fail(request, email, admin.id, ip, 'inactive');

      const at = now();
      const step = verifyTotp({
        secret: openTotpSecret(admin.totp_secret, config.totpKey),
        code: totp,
        at,
        lastStep: admin.totp_last_step,
      });
      if (step === null) return fail(request, email, admin.id, ip, 'totp');

      // Шаг TOTP «занимается» условным UPDATE: из двух параллельных входов с одним кодом
      // пройдёт один (RFC 6238 §5.2).
      const signedIn = await db.transaction().execute(async (trx) => {
        const claimed = await trx
          .updateTable('admin_users')
          .set({ totp_last_step: step, last_login_at: at })
          .where('id', '=', admin.id)
          .where('is_active', '=', true)
          .where((eb) => eb.or([eb('totp_last_step', 'is', null), eb('totp_last_step', '<', step)]))
          .returning(['id', 'email', 'role'])
          .executeTakeFirst();
        if (claimed !== undefined) {
          await writeAudit(
            trx,
            { adminId: admin.id, ip },
            {
              action: 'login',
              entity: AUTH_AUDIT_ENTITY,
              entityId: admin.id,
              diff: null,
            },
          );
        }
        return claimed;
      });
      if (signedIn === undefined) return fail(request, email, admin.id, ip, 'totp_replay');

      await limiter.succeeded(email, ip);
      const { token } = await sessions.create(signedIn.id);
      reply.header('set-cookie', sessionCookie(token, config.sessionMaxAgeSeconds));
      reply.header('cache-control', 'no-store');
      return { admin: { id: signedIn.id, email: signedIn.email, role: signedIn.role } };
    },
  });

  app.route({
    ...ctx.route(adminLogoutRoute),
    handler: async (request, reply) => {
      const actor = actorOf(request);
      const token = readSessionCookie(request.headers.cookie);
      if (token !== null) await sessions.destroy(token);
      await writeAudit(db, actor, {
        action: 'logout',
        entity: AUTH_AUDIT_ENTITY,
        entityId: actor.adminId,
        diff: null,
      });
      reply.header('set-cookie', clearSessionCookie());
      return { ok: true as const };
    },
  });

  app.route({
    ...ctx.route(adminMeRoute),
    handler: async (request, reply) => {
      reply.header('cache-control', 'no-store');
      return { admin: requireAdmin(request) };
    },
  });
};
