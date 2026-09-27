// Длины полей фильтров — как в схемах admin API (@tema/contracts): длиннее сервер отвечает 400
// с текстом zod, поэтому ограничиваем ввод сразу. Совпадение проверяет test/resources.test.ts.

/** `?q=` списков: `adminSearchSchema` — до 200 символов. */
export const SEARCH_MAX_LENGTH = 200;

/** Фильтры журнала `entity` и `entity_id`: `adminAuditListQuerySchema` — до 100 символов. */
export const AUDIT_FILTER_MAX_LENGTH = 100;
