# @tema/domain

Доменная логика без знания о платформе (PLAN §4.1, §16): ни Telegram, ни ЮKassa, ни БД здесь не импортируются. Только чистые функции — данные передаёт вызывающий код.

| Модуль | Что | Этап |
|---|---|---|
| `access.ts` | `accessUntil`, `resolveAccess` (state/until/hasAccess), `daysLeft`, `trialEndsAt` (PLAN §8.1). Подписки (`subscriptions`) — необязательный вход, заполнится на этапе 5.1 | 1 (триал), 4.3, 5.1 |
| `money.ts` | `discountPercent` и `discountTone` (§6.2, §19 п. 30), курс KZT с наценкой `kztPerRubWithMarkup`, `kopecksToKzt`, разбор курса ЦБ `kztPerRubFromCbr` (§8.5) | 1.4, 1.5 |
| `contacts.ts` | `validateContact` — проверка и нормализация контактов по типам (§19 п. 37); `findContactsInText` — предупреждение модератору о контактах в тексте товара (§6.2 п. 4); `normalizeCatalogName` (NFC) | 1.2, 1.6 |

Дальше по плану:

| Что | Этап |
|---|---|
| Стейт-машина подписки, `applyPayment`, конфликт провайдеров (PLAN §8.1, §9) | 5.1 |
| Биллинг-правила: автосписания, повторы D+1/3/5 (PLAN §8.3) | 5.3 |

Соглашения: деньги в рублях — целые копейки (как в БД, §9); даты — `Date` (UTC).
