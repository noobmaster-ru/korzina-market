# @tema/yookassa

Прямая интеграция с ЮKassa API v3 (PLAN §8.3, §16) — реализация интерфейса `PaymentProvider` из `@tema/platform` (PLAN §4.1).

| Что | Этап |
|---|---|
| Клиент API v3: создание платежа, idempotence key, `metadata.payment_row_id` | 5.2 |
| Вебхуки: IP allowlist + повторный GET платежа | 5.2 |
| Автосписания по сохранённому способу оплаты | 5.3 |
| Чеки 54-ФЗ: `vat_code`, `payment_mode` из конфига (пилот — тестовый магазин, PLAN §19 п. 2) | 5.2, 7.5 |

На этапе 0 — только заглушка `src/index.ts`.
