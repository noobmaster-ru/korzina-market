# @tema/domain

Доменная логика без знания о платформе (PLAN §4.1, §16): ни Telegram, ни ЮKassa, ни БД здесь не импортируются. Только чистые функции — данные передаёт вызывающий код.

| Модуль | Что | Этап |
|---|---|---|
| `access.ts` | `accessUntil`, `resolveAccess` (state / until / endsAt / hasAccess), `daysLeft`, `trialEndsAt` (PLAN §8.1). Подписки — `subscriptionPaidUntil` (для показа), `subscriptionAccessEnd` (с запасом на продление 24 ч, `RENEWAL_GRACE_MS`, решение 29.09.2026), `subscriptionLapsed`. Источники читает `loadAccessSources` (@tema/db) | 1 (триал), 4.3, 5.1 |
| `subscription.ts` | `decideSucceededPayment` — что сделать с успешным платежом: новая подписка, продление, повторное оформление, дубль, конфликт провайдеров (§8.1, §8.3 п. 5, 8). Транзакцию ведёт `applyPayment` в apps/worker. `periodEndAfterRefund` — откат периода при возврате (§8.3 п. 9). `billingStatus` — статус для B2 и «Настроек» (§7.2 «Техника») | 5.1 |
| `money.ts` | `discountPercent` и `discountTone` (§6.2, §19 п. 30), курс KZT с наценкой `kztPerRubWithMarkup`, `kopecksToKzt`, разбор курса ЦБ `kztPerRubFromCbr` (§8.5) | 1.4, 1.5 |
| `contacts.ts` | `validateContact` — проверка и нормализация контактов по типам (§19 п. 37); `findContactsInText` — предупреждение модератору о контактах в тексте товара (§6.2 п. 4); `normalizeCatalogName` (NFC) | 1.2, 1.6 |

Дальше по плану:

| Что | Этап |
|---|---|
| Биллинг-правила: автосписания, повторы D+1/3/5, жёсткие и мягкие отказы (PLAN §8.3) | 5.3 |

Соглашения: деньги в рублях — целые копейки (как в БД, §9); даты — `Date` (UTC).
