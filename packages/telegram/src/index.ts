// Реализация платформы Telegram (PLAN §4.1, §16): initData, транспорт Bot API через ретранслятор,
// тексты бота и разметка HTML Telegram.
export {
  type ApiRootPool,
  type ApiRootPoolEvent,
  type ApiRootPoolOptions,
  type ApiRootStatus,
  createApiRootPool,
  DEFAULT_HEALTH_INTERVAL_MS,
  DEFAULT_HEALTH_TIMEOUT_MS,
  type ParseApiRootsOptions,
  parseApiRoots,
  RELAY_KEY_HEADER,
} from './api-roots.ts';
export {
  BOT_BANNER_KEYS,
  BOT_BANNERS,
  BOT_PLACEHOLDERS,
  BOT_TEXT_KEYS,
  BOT_TEXTS,
  type BotBannerKey,
  type BotPlaceholder,
  type BotTextFormat,
  type BotTextGroup,
  type BotTextKey,
  type BotTextProblem,
  type BotTextSpec,
  type BotTextVars,
  botTextSpec,
  formatApproxCount,
  isBotBannerKey,
  isBotTextKey,
  renderBotText,
  validateBotText,
} from './bot-texts.ts';
export { checkTelegramHtml, escapeHtml, type HtmlCheck, type HtmlIssue } from './html.ts';
export {
  createTelegramAuth,
  DEFAULT_INIT_DATA_MAX_AGE_S,
  type InitDataToSign,
  signInitData,
  type TelegramAuthOptions,
} from './init-data.ts';
export { REDACTED, redactBotToken, sanitizeError } from './redact.ts';
export {
  type BotApiTransport,
  type BotApiTransportOptions,
  createBotApiTransport,
  type RelayFetch,
} from './transport.ts';
