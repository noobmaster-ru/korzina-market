// Bot API с рантаймом grammY (PLAN §7.1–7.4, §8.4): сообщения с HTML, клавиатурой и баннером,
// закрытый канал, повторы при 429 и 5xx, счета и возвраты Stars. Отдельный вход
// `@tema/telegram/bot-api`, как у `@tema/storage/s3`: главный вход (тексты бота, initData) grammY
// не тянет. Пользуются им apps/bot, apps/worker и apps/api — ссылка на счёт Stars для шторки
// оплаты (этап 5.4).
export { isMemberStatus } from './channel.ts';
export {
  editTelegramMessage,
  sendTelegramMessage,
  telegramMessenger,
  toInlineKeyboardMarkup,
} from './messenger.ts';
export { createRetryTransformer } from './retry.ts';
export {
  createStarsInvoiceLink,
  parseStarsPayload,
  STARS_INVOICE_DESCRIPTION,
  STARS_SUBSCRIPTION_PERIOD_S,
  type StarsInvoice,
  StarsRejectedError,
  starsPayload,
  starsProvider,
} from './stars.ts';
