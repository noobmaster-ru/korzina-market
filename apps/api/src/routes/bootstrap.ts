import { type BootstrapResponse, bootstrapRoute, parseAuthorization } from '@tema/contracts';
import type { RouteModule } from '../app.ts';
import { ApiError } from '../errors.ts';
import { upsertUserByIdentity } from '../users.ts';

/**
 * GET /api/v1/bootstrap (§6.1): `Authorization: tma <initDataRaw>` → проверка HMAC →
 * upsert пользователя → новая сессия. Всё, что нужно клиенту на старте, — одним ответом.
 */
export const bootstrapRoutes: RouteModule = (app, ctx) => {
  app.route({
    ...ctx.route(bootstrapRoute),
    handler: async (request, reply): Promise<BootstrapResponse> => {
      const authorization = parseAuthorization(request.headers.authorization);
      if (authorization?.scheme !== 'tma') {
        throw new ApiError('unauthorized', 'Нужен заголовок Authorization: tma <initData>');
      }

      const verified = await ctx.platformAuth.verify(authorization.initDataRaw);
      if (!verified.ok) {
        // Причина — только в лог: клиенту хватает кода (expired → перезапуск Mini App).
        request.log.info({ reason: verified.reason }, 'bootstrap: launch-данные отклонены');
        throw verified.code === 'expired'
          ? new ApiError('init_data_expired', 'initData устарела')
          : new ApiError('init_data_invalid', 'initData не прошла проверку');
      }

      const user = await upsertUserByIdentity(ctx.db, verified.identity);
      const session = await ctx.sessions.create({
        userId: user.id,
        platform: user.identity.platform,
      });
      if (user.created) {
        request.log.info({ userId: user.id }, 'bootstrap: новый пользователь');
      }

      // В ответе токен сессии: ни браузер, ни прокси не должны его кэшировать.
      reply.header('cache-control', 'no-store');
      return {
        session: { token: session.token, expires_at: session.expiresAt.toISOString() },
        user: {
          id: user.id,
          currency: user.currency,
          identity: {
            platform: user.identity.platform,
            username: user.identity.username,
            first_name: user.identity.firstName,
            last_name: user.identity.lastName,
            language_code: user.identity.languageCode,
          },
        },
        bot_started: user.identity.botStartedAt !== null,
        allows_write_to_pm: user.identity.allowsWriteToPm,
      };
    },
  });
};
