// Контракты API на zod 4 (PLAN §6, §16). На проводе snake_case, как в §6.1/§6.2.
import { bootstrapRoute } from './bootstrap.ts';
import { healthRoute } from './health.ts';

export {
  bearerAuthorization,
  type ParsedAuthorization,
  parseAuthorization,
  sessionTokenSchema,
  tmaAuthorization,
} from './auth.ts';
export {
  type BootstrapResponse,
  bootstrapResponseSchema,
  bootstrapRoute,
  bootstrapUserSchema,
  identitySchema,
  sessionSchema,
} from './bootstrap.ts';
export {
  type Currency,
  currencySchema,
  isoDateTimeSchema,
  type PlatformName,
  platformSchema,
} from './common.ts';
export {
  ERROR_CODES,
  ERROR_HTTP_STATUS,
  type ErrorCode,
  type ErrorResponse,
  errorBody,
  errorCodeSchema,
  errorResponseSchema,
} from './errors.ts';
export {
  type HealthResponse,
  healthCheckStatusSchema,
  healthResponseSchema,
  healthRoute,
} from './health.ts';
export {
  ACCESS_CACHE_CONTROL,
  defineRoute,
  type HttpMethod,
  type RouteAuth,
  type RouteContract,
  type RouteSchema,
} from './route.ts';

/** Все маршруты — для контрактного теста paywall (§18.8) и генерации OpenAPI. */
export const routes = {
  health: healthRoute,
  bootstrap: bootstrapRoute,
} as const;
