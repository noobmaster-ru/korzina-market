# @tema/yookassa

Прямая интеграция с ЮKassa API v3 (PLAN §8.3, §16) — реализация интерфейса `PaymentProvider` из `@tema/platform` (PLAN §4.1).

| Модуль | Что | Этап |
|---|---|---|
| `client.ts` | Клиент: платежи, список платежей (сверка), возвраты. HTTP Basic, `Idempotence-Key`; при сети, таймауте, 5xx, 429 и 202 — повтор с тем же ключом, потом `YooKassaError` с `retriable` | 5.2 |
| `remote.ts` | Платёж ЮKassa → `RemotePayment` — вход `applyPayment` (apps/worker) | 5.2 |
| `provider.ts` | `yookassaProvider`: первая оплата (redirect, `save_payment_method`), автосписание по `payment_method_id`, возврат; `metadata {payment_row_id, subscription_id, kind, period_no}` | 5.2, 5.3 |
| `receipt.ts` | Чек 54-ФЗ: email, позиция «услуга». `vat_code`, `payment_subject`, `payment_mode` — из конфига (PLAN §19 п. 2): staging и прод — `vat_code` 8 (ИП на УСН с НДС 7 %, `infra/deploy/<env>.env`); `payment_mode` [уточнить, этап 8.5] | 5.2 |
| `webhook.ts` | IP allowlist уведомлений (подсети ЮKassa, IPv4 и IPv6) и разбор тела | 5.2 |
| `testing.ts` | `@tema/yookassa/testing`: подменный сервер API v3 для тестов api и worker — идемпотентность, оплата и отмена по команде, исход автосписаний, сбои | 5.2 |
