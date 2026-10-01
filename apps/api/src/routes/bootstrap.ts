import { type BootstrapResponse, bootstrapRoute, parseAuthorization } from '@tema/contracts';
import { accessDto, loadAccess } from '../access.ts';
import type { RouteModule } from '../app.ts';
import { avatarStale } from '../avatars.ts';
import { sharedCatalogCache } from '../catalog/cache.ts';
import { loadFavoritesSummary } from '../catalog/favorites-summary.ts';
import { photoDto } from '../catalog/photos.ts';
import { consumeRateLimit } from '../catalog/rate-limit.ts';
import { requestSettings } from '../catalog/settings.ts';
import { cachedCatalogSnapshot } from '../catalog/snapshot.ts';
import { ApiError } from '../errors.ts';
import { loadFx } from '../fx.ts';
import { loadPaywall } from '../paywall.ts';
import { launchDataHash } from '../sessions.ts';
import { upsertUserByIdentity } from '../users.ts';

/**
 * GET /api/v1/bootstrap (§6.1): `Authorization: tma <initDataRaw>` → проверка HMAC →
 * upsert пользователя → новая сессия. Всё, что нужно клиенту на старте, — одним ответом:
 * доступ (§8.1), избранное (наборы id и счётчики), плитки и дерево категорий с версией,
 * курс KZT (§8.5), данные шторки оплаты (§8.2, решение 11).
 * Плитки и дерево — из общего кэша каталога по версии (§6.4, src/catalog/cache.ts): их же
 * отдаёт `GET /v1/tiles`.
 *
 * Rate limit (§6.4) — сразу после проверки initData, до upsert и сессии: ключ — проверенная
 * личность платформы (platform, external_id), она 1:1 соответствует users.id. Без лимита одна
 * initData (живёт 24 ч) давала бы сколько угодно сессий в Valkey и записей в БД. По IP не
 * считаем: за NAT операторов мобильной связи один адрес у многих пользователей.
 */
export const bootstrapRoutes: RouteModule = (app, ctx) => {
  const cache = sharedCatalogCache(ctx, app.log);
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

      const { identity } = verified;
      await consumeRateLimit(
        ctx.valkey,
        request,
        reply,
        [
          {
            scope: 'bootstrap',
            subject: `${identity.platform}:${identity.externalId}`,
            limit: ctx.bootstrapRateLimitPerMin,
          },
        ],
        ctx.now(),
      );

      const user = await upsertUserByIdentity(ctx.db, identity);
      // Фото профиля (§5.4): не спрашивали или больше недели назад — задача worker. Сбой постановки
      // bootstrap не роняет: фото подтянется на следующем входе.
      const avatarJob =
        ctx.avatars !== null && avatarStale(user.identity.avatarCheckedAt, ctx.now())
          ? ctx.avatars.enqueue(user.identity.id).catch((err: unknown) => {
              request.log.warn({ err }, 'bootstrap: не удалось поставить avatars.fetch');
            })
          : undefined;
      const [session, access, catalog, fx, payments] = await Promise.all([
        ctx.sessions.create({
          userId: user.id,
          platform: user.identity.platform,
          launchDataHash: launchDataHash(authorization.initDataRaw),
        }),
        loadAccess(ctx.db, user.id, ctx.now()),
        requestSettings(ctx.db, request).then((settings) =>
          cachedCatalogSnapshot(cache, ctx.db, ctx.imgproxy, settings.catalogVersion),
        ),
        loadFx(ctx.db),
        loadPaywall(ctx.db, user.id),
      ]);
      if (access === null) {
        // Пользователя удалили между upsert и чтением — клиент просто повторит bootstrap.
        throw new Error('bootstrap: пользователь исчез после upsert');
      }
      const favorites = await loadFavoritesSummary(ctx.db, user.id, access.hasAccess);
      await avatarJob;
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
            avatar: photoDto(ctx.imgproxy, user.identity.avatar, 'avatar'),
          },
        },
        bot_started: user.identity.botStartedAt !== null,
        allows_write_to_pm: user.identity.allowsWriteToPm,
        access: accessDto(access),
        favorites,
        catalog,
        fx,
        payments,
        features: { marketplace_search: ctx.marketplace !== null },
      };
    },
  });
};
