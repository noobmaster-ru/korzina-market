// Реализация платформы Telegram (PLAN §4.1, §16): initData, транспорт Bot API через ретранслятор,
// тексты бота, разметка HTML Telegram, клавиатуры и лимитер отправки. Отправка с рантаймом grammY —
// отдельный вход `@tema/telegram/bot-api` (bot-api.ts).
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
  BOT_CALLBACKS,
  checkoutFormKeyboard,
  mainKeyboard,
  parsePayRefresh,
  paymentKeyboard,
  paymentSheetUrl,
  payRefreshData,
  refreshLinkKeyboard,
} from './bot-keyboards.ts';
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
  SUPPORT_FALLBACK,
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
  createSendLimiter,
  type LimiterStore,
  SEND_LIMIT_DEFAULTS,
  SEND_LIMIT_GLOBAL_KEY,
  type SendLimiter,
  type SendLimiterOptions,
  type SendPriority,
  sendLimitChatKey,
} from './send-limiter.ts';
export {
  type BotApiTransport,
  type BotApiTransportOptions,
  createBotApiTransport,
  type RelayFetch,
} from './transport.ts';
