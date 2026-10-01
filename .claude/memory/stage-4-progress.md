---
name: stage-4-progress
description: "Этап 4 ЗАКРЫТ 29.09.2026 (коммит 1008fc2 в stage-4, живая проверка на staging пройдена); текущий этап — 5; что сделано в 4.x и хвосты для этапа 5 — читать первым после /clear"
metadata:
  node_type: memory
  type: project
  originSessionId: 67c85ecb-bc73-403c-a858-bbf068ed7e11
  modified: 2026-09-29T11:59:58.080Z
---

## Итог
Этап 4 закрыт 29.09.2026: пользователь проверил на staging (деплой a45282c, CI run 36557229235) чек-лист §18 п. 9 и канал — «всё работает». В CLAUDE.md строка «Закрыт 29.09.2026», «Текущий этап: **5**» (коммит 1008fc2). Ветка `stage-4`: 1008fc2 и 0305848 запушены 29.09.2026, `main` = `stage-4` = 0305848, staging выкачен (CI run 36563356263).

## Коммиты этапа (stage-4)
- f73fb84 — бренд «ТЕМА» вместо `{BRAND}` + FAQ без конкурсов.
- 03bacc2 — 4.2: реестр текстов `packages/telegram/src/bot-texts.ts`, `html.ts`, страница «Бот» в админке.
- ed71287 — 4.1: worker `bot.profile_sync`, флаг `BOT_PROFILE_SYNC` только в compose.prod.
- 61681b3 — 4.6: `outbox.dispatch`, `enqueueOutbox` (@tema/db), лимитер в Valkey, `bot.faq`.
- 863ba06 — 4.3: атомарный триал (`apps/bot/src/trial.ts`), `access.recompute`.
- fb614f8 — 4.4: `apps/bot/src/actions.ts`, `deps.ts`, обработчики, дедупликация апдейтов в Valkey.
- a45282c — 4.5: канал — миграция `channel_invites`, worker `src/channel/`, `src/access/sources.ts` (lockUserAccess), `telegramMessenger`, TG_CHANNEL_ID.
- 1008fc2 — закрытие этапа.

## Хвосты для этапа 5 и позже
- 5.1: подписки добавить в `apps/worker/src/access/sources.ts` (единое место источников доступа для recompute и канала), в B2 (render.ts: `paid`/`past_due` сейчас бросают) и в `/start` бота (`actions.ts`: resolveAccess только по триалу).
- Оплата → `access.recompute` {user_id} → при переходе из `inactive` сам поставит `channel.invite`; B6 с инвайтом «если ещё не в канале» (§7.2) — этап 5.
- Кнопки оплаты под B4 — флаги «ЮKassa в боте» / «Telegram Stars» в «Настройках» (сейчас выключены).
- `faq_delay_s` на staging — пользователь ставил 60 для проверки; напомнить вернуть 660, если не вернул.
- prod-канал: id **-1004495486640** («ТЕМА канал», частный), в prod.env — коммит 0305848. Прод-бот @temamarketplace_bot (id 8863344256) — администратор, can_invite_users и can_restrict_members = true (проверено 29.09.2026 после того, как пользователь его добавил; до этого getChat — chat not found). Проверка — Bot API getChat/getChatMember с BOT_TOKEN_PROD из корневого .env через curl + jq, токен не печатать; api.telegram.org с Mac доступен напрямую.
- `{SUPPORT}` — пользователь 29.09.2026 ещё раз: пока оставить @noobmaster_rus ([[support-contact]]). Баннеры B1/B3/B4 — пока пропускаем (решение 29.09.2026), сообщения уходят текстом.
- Открыты с этапа 0: 0.4 (запасной ретранслятор), 0.8.

## Решения пользователя 29.09.2026 (коротко)
Все сообщения — worker через outbox; баннер не загружен → текстом; {SUPPORT}=@noobmaster_rus временно; бренд «ТЕМА»; Main Mini App не включаем; ссылки https://<APP_DOMAIN>/offer и /privacy; кнопки оплаты B4 по флагам → web_app /home?sheet=payment; BOT_TOKEN в .env = staging-бот (long polling локально не запускать); коммит после каждого пункта, пуш — пользователь.

## Ловушки этапа 4
- pg-boss 12.34: при NOTIFY опрос раз в 30 с → в outbox `pollingIntervalSeconds`/`notifyPollingIntervalSeconds` = 1; задачи одной транзакции имеют одно `created_on` — одному пользователю одно сообщение на транзакцию. `send` в несуществующую очередь падает — регистрация, которая ставит задачи в чужие очереди, создаёт их сама (`createQueue` идемпотентен, `updateQueue` применяет и `notify`).
- `forbidBundledDependencies`: сторонний пакет из `@tema/*` объявлять в package.json приложения.
- `kysely migrate make` даёт префикс по текущему UTC, а миграции 29.09 названы 10:00…14:00 — новую переименовывать в следующий «час» (20260929150000…), иначе Migrator не примет.
- Атрибуция коммитов: `.claude/settings.json` attribution.commit = "hide" → строк атрибуции в сообщении НЕТ.
- Вход на staging — [[staging-server-access]].

**Why:** контекст сессии кончается; без этого следующая сессия не знает, что этап 4 закрыт и что тянется в этап 5.

**How to apply:** после /clear: прочитать этот файл, [[stage-branches]], [[local-toolchain]]; `git log --oneline -5`. Этап 5 начинать в новой ветке `stage-5` от `stage-4` (после пуша 1008fc2), с PLAN §8, §9 и пункта 5.1.
