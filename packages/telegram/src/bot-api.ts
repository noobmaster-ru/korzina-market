// Отправка через Bot API с рантаймом grammY (PLAN §7.1–7.3): сообщения с HTML, клавиатурой и
// баннером, повторы при 429 и 5xx. Отдельный вход `@tema/telegram/bot-api`, как у
// `@tema/storage/s3`: apps/api импортирует из главного входа тексты бота и initData, и grammY с
// auto-retry в его бандл не попадают. Пользуются им apps/bot и apps/worker.
export { sendTelegramMessage, toInlineKeyboardMarkup } from './messenger.ts';
export { createRetryTransformer } from './retry.ts';
