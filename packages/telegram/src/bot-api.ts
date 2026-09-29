// Bot API с рантаймом grammY (PLAN §7.1–7.4): сообщения с HTML, клавиатурой и баннером, закрытый
// канал, повторы при 429 и 5xx. Отдельный вход `@tema/telegram/bot-api`, как у
// `@tema/storage/s3`: apps/api импортирует из главного входа тексты бота и initData, и grammY с
// auto-retry в его бандл не попадают. Пользуются им apps/bot и apps/worker.
export { isMemberStatus } from './channel.ts';
export { sendTelegramMessage, telegramMessenger, toInlineKeyboardMarkup } from './messenger.ts';
export { createRetryTransformer } from './retry.ts';
