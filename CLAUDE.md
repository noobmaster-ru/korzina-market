# CLAUDE.md — проект «Корзина»: Telegram-бот + Mini App, аналог «БАЗА»

Платная подписка открывает доступ к каталогу поставщиков. **Этап 6 и базовая версия этапа 7 приняты заказчиком; корзина WB (7.10) также принята.** Артикул 7.9 и меню/инструкции 7.11 опубликованы на staging (PR #7, main `2ea56e4`, успешный CI/deploy), отдельная приёмка открыта. **Следующий этап 8 — качество подбора товаров и корзин WB: мультимодальные эмбеддинги, pgvector, гибридный поиск, реранкер и до 20 кандидатов (PLAN §6.6/§17.2). Прежний этап 8 стал этапом 9 — hardening и запуск пилота; он остаётся отложенным.** Ozon/Яндекс Маркет отключены, расширение каталога — отдельная работа. Оплата только банковской картой ЮKassa; боевой магазин проверен, незавершённые живые сценарии этапа 5 перечислены ниже. Прод-сервер: заказчик сообщил IP `195.58.34.191` (03.10.2026), DNS `korzina-market.ru` подтверждён; первый CI/автодеплой приложения подтверждён. Stage перенесён на managed PostgreSQL/Valkey, новый домен и @korzina_market_test_bot; доверенный HTTPS и живые проверки каталога/доступов/WB подтверждены, приёмка владельцем открыта. Владелец слил PR #9 в main `144425d`, первый prod CI/автодеплой 37135907901 успешен: @korzina_market_bot и семь сервисов healthy; новые prod app/root/admin имеют trusted HTTPS, оферта/политика200; приёмка владельцем открыта. ЮKassa и замена Telegram-прокси отложены, см. актуальную память.

## Источники правды
| Файл | Что там |
|---|---|
| [PLAN.md](PLAN.md) | Полный технический план. Ссылки вида «§N» ведут туда. Перед задачей читай нужный раздел, а не весь файл |
| [TEXTS.md](TEXTS.md) | Тексты бота и Mini App, 1 в 1 с конкурентом, плюс список конфликтов ⚠️ |
| [.claude/memory/MEMORY.md](.claude/memory/MEMORY.md) | Индекс архива Claude Code и актуальных заметок: решения, ход этапов, ловушки тулчейна, тестов и CI. Статусы сверять с текущим Git и указаниями пользователя; описание — [.claude/README.md](.claude/README.md) |
| `baza_competitor/IMG_9286–9328.PNG` | Скриншоты конкурента: эталон UI и поведения. У 9303 и 9320 нет ICC-профиля, у остальных Display P3 → для CSS переводить в sRGB (§12.0) |

## Правила работы
1. **Общение и документы — на русском.**
2. **Не придумывать продуктовые фичи.** Делаем только то, что видно на скриншотах, решено заказчиком (PLAN §1) или требуется законом или платформой. Неизвестное помечаем `[уточнить]` или `[ждём скрин]`, ставим значение по умолчанию и спрашиваем пользователя.
3. **Отклонение от конкурента** допустимо только по решению заказчика или по закону/платформе. Каждое отклонение помечать в коде или PR ссылкой на § плана.
4. **Дизайн — по токенам §12, pixel-perfect.** Новые значения берём из замеров скриншотов, а не на глаз.
5. **Секреты не коммитить.** Используем `sops` + age, в репозитории только `.env.example`.
6. **Коммитить только по просьбе пользователя.** Атрибуция отключена в `.claude/settings.json`.
7. **Закончил задачу — отметь `[x]`** в чек-листе ниже. Команды сборки, запуска и тестов, как только появятся, дописывай в раздел «Команды».
8. **Этап закрывается только после проверки** его «Готово, когда…» и соответствующего пункта PLAN §18.

## Ключевые решения (подробно — PLAN §1)
- **Стек.** TypeScript везде:
  - фронт: React 19.3 + Vite 8, TanStack Router/Query/Virtual, Tailwind 4.3, `@tma.js/sdk-react` 3 (в бандле, без telegram.org), Motion 13, Embla 8.6, Base UI Drawer, lucide-react;
  - бэкенд: Node 24 LTS (→ 26 LTS после 28.10.2026), Fastify 5, zod 4, Kysely 0.29, PostgreSQL 18, Valkey 9, pg-boss 12;
  - бот: grammY 1.46;
  - админка: Refine v5 + antd;
  - монорепо: pnpm + Turborepo; проверки — Biome, tsc 7, Vitest, Playwright, k6.
- **Хостинг.** Приложения на VPS, PostgreSQL/Valkey в отдельных managed-сервисах Timeweb в РФ (152-ФЗ); серверные контейнеры БД больше не создавать. По схеме заказчика 03.10.2026: prod 4 vCPU / 16 ГБ / 50 ГБ, stage 2 vCPU / 2 ГБ / 40 ГБ; imgcache prod 10 ГБ. VPS в Нидерландах — **только** ретранслятор Bot API: Caddy без логов, бот работает через long polling с `apiRoot`.
- **Один origin** `app.<domain>`: `/`, `/api`, `/img`, `/pay`.
- **Оплата.** ЮKassa (ссылка в боте, как у конкурента; риск по ToS принят, есть флаги) только банковской картой; Stars убраны решением заказчика 01.10.2026 (PLAN §19 п. 60). Тариф: **месяц бесплатно без карты** (триал со старта `/start`), затем **499 ₽/мес** с автопродлением.
- **Без доступа каталог виден.** Скрыты контакты, список, страница и ассортимент поставщиков. Замок и размытие конкурента **не переносим**.
- **«Оформить подписку»** открывает шторку оплаты в Mini App.
- **Только Telegram, но с заделом под MAX:** `user_identities`, интерфейсы в `packages/platform`, фронтовый модуль `apps/miniapp/src/platform`.
- **Бренд** — «Корзина» (переименование по решению заказчика 03.10.2026, PLAN §19 п. 63). Лого, баннеры и иллюстрации заказчик пришлёт позже, до этого — заглушки.

## Инфраструктура перед этапом 8 — 03.10.2026

- [x] Подготовлены CI для dev/main, автодеплой dev на stage и автоматический prod после успешного CI (последнее уточнение заказчика); раздельные STAGE_DEPLOY_*/PROD_DEPLOY_* settings и два STAGE_/PROD_REGISTRY. Первый bootstrap с STAGE_DEPLOY_ENABLED=false. Постоянный образ PostgreSQL из CI убран.
- [x] Серверный Compose и мониторинг переведены на managed PostgreSQL/Valkey без контейнеров/томов БД. Локальные/CI тестовые БД сохранены.
- [x] Добавлены нормализация POSTGRESQL_*/REDIS_* credentials, URI-кодирование, публичные CA/verify-full, preflight перед миграциями и блокировка смены источников у существующих писателей.
- [x] Stage SOPS подготовлен: новые DATABASE_URL/VALKEY_URL/BOT_TOKEN/TIMEWEB_DNS_TOKEN, остальные ключи сохранены; шифрование и round-trip проверены без plaintext-файлов. Новому @korzina_market_test_bot подтверждены admin/права канала.
- [x] Stage PostgreSQL после повторного применения прав поддержкой подключается локально/с VPS, TLS и CREATE на БД/public подтверждены. Redis stage/prod и prod PostgreSQL отвечают; stage Redis проверен с VPS, каталог восстановлен.
- [x] Все шесть новых GitHub SSH/registry secrets присутствуют. Stage SSH/registry работают из Actions. Вход на prod как deploy через отдельный CI-ключ, права .ssh/authorized_keys и host key проверены; prod SSH/pull из Actions подтверждены первым выпуском.
- [x] Prod host подготовлен: Docker29.8.2/Compose5.6.0/SOPS3.13.3/age1.2.1, deploy в docker, swap/UFW/SSH hardening, CI-ключ сохранён. Созданы отдельный prod age и базовый prod SOPS, проверены round-trip/Compose/registry login. 22 infra теста и 6 API guard-тестов успешны. Через SSH forwarding prod подтверждены PG18.6/TLS/CREATE и Valkey9.1.0 без writes; getMe с prod через relay подтвердил @korzina_market_bot. Application-container preflight и первый prod выпуск подтверждены.
- [x] Full public/pgboss stage и 27 Redis-ключей с абсолютными TTL перенесены; row counts/содержимое 45 таблиц/sequences совпали. CI и первый Deploy dev успешны, новый stage-бот и app-сервисы healthy на managed-БД. Старые БД/тома сохранены.
- [x] Новые stage app/landing/admin HTTPS 200, app имеет доверенный Let's Encrypt. На новом app-домене bootstrap новым HMAC 200/старым 401, текстовый поиск/товар/AVIF/WebP 200, inactive → suppliers 402; артикул и корзина WB ready. CI 37133648482 и Deploy 37134320534 (`61ed865`) успешны, 7 app-сервисов healthy. STAGE_DEPLOY_ENABLED=true; menu button нового бота ведёт на новый app-домен.
- [ ] Приёмка переезда владельцем в Telegram; ручная проверка Main Mini App в BotFather. Факт HTTP/getMe не заменяет эти проверки.
- [x] Dev/workflow опубликованы, первый stage Deploy из Actions успешен, CI SSH/registry settings работают.
- [x] Первый prod CI/Deploy 37135907901 для main `144425d` после merge PR #9 владельцем успешен. Семь app-сервисов healthy, getMe/menu button нового бота и managed preflight успешны; seed создал plans/settings/FAQ/categories.
- [x] Prod app/root/admin доверенный HTTPS получен 03.10.2026 16:33UTC. Внешние Mini App/health/admin/offer/privacy200, stage offer/privacy200; URL документов следуют окружению.
- [x] Photo-S3 разделён: stage→stage-korzina-photos,prod→prod-korzina-photos; новые SOPS и upload/imgproxy origins применены. Все42483 каталожных файла совпали в обоих бакетах с источником по размеру/ETag, публичных ACL grants нет; повторной загрузки не делали.
- [x] В prod перенесён только каталог:7973 товара/132поставщика/44категории/26607связей фото. Существующие prod UUID категорий/плиток и данные25 остальных public-таблиц сохранены; отдельные encrypted snapshots. На обоих app-доменах bootstrap/категории/подкатегории/поиск/16фото WebP+AVIF/аватар200; версия кэша обновлена.27infra тестов и3интеграционных bootstrap-теста прошли.
- [ ] Приёмка prod Mini App владельцем; мониторинг и копия age в менеджере паролей остаются открытыми. Lifecycle/CORS новых бакетов и отдельные ограниченные S3-учётки не проверены.
- [ ] Новые изолированные сети Корзины stage/prod и проверенные private IP/TLS: оба VPS сейчас в Notification Bot Net, все managed-БД в Intelligent Amalthea; по иконкам похоже BGP/OVN, перенос managed-БД уточняется у Timeweb — владелец написал в поддержку. GitHub variables/KNOWN_HOSTS и наличие новых secrets проверены.
- [ ] Provider backups/PITR/восстановление отложены заказчиком 03.10.2026. Managed-мониторинг открыт; ЮKassa и замена Telegram-прокси отложены заказчиком.

Ранбук и точные GitHub variables/secrets: [infra/deploy/MANAGED.md](infra/deploy/MANAGED.md).

## Команды
Нужны Node ≥ 24 (прод — 24 LTS, `.node-version`), pnpm 12 (`packageManager`), Docker. Для секретов — `sops` и `age`.

| Что | Команда |
|---|---|
| Установка | `pnpm install` |
| Dev-инфра (postgres, valkey, imgproxy, imgcache, caddy) | `pnpm infra:up` / `pnpm infra:down` (без `-v`, тома не трогаем) → https://app.localhost:8443 |
| Проверка dev-инфры | `pnpm infra:smoke` |
| Окружение | `cp .env.example .env`, вписать `BOT_TOKEN` тестового бота |
| Миграции / сиды / типы БД | `pnpm db:migrate`, `pnpm db:seed`, `pnpm db:codegen`; также `pnpm --filter @tema/db migrate:down \| migrate:list \| migrate:make <name> \| codegen:check` |
| initData для Mini App вне Telegram | `pnpm dev:init-data` (пишет `apps/miniapp/.env.local`) |
| Dev всех приложений | `pnpm dev` (или `pnpm --filter @tema/<api\|bot\|worker\|miniapp> dev`) |
| Линт / формат | `pnpm lint` / `pnpm format` |
| Типы | `pnpm typecheck` |
| Тесты | `pnpm test` (нужна dev-инфра: тесты создают одноразовые БД на `TEST_DATABASE_URL`) |
| Сборка | `pnpm build` (api/bot/worker → `apps/*/dist/main.js`, miniapp → `apps/miniapp/dist` + `csp-hashes.json`, admin → `apps/admin/dist`) |
| Всё сразу | `pnpm check` (линт, типы, тесты, сборка, `pnpm size`; E2E и Lighthouse — отдельно) |
| Админка (dev) | `pnpm --filter @tema/admin dev` → https://admin.localhost:8443 (нужны `pnpm infra:up` и `pnpm --filter @tema/api dev`) |
| Создать администратора | `pnpm --filter @tema/api admin:create -- --email <email> --role admin\|moderator [--generate-password] [--reset]`; на сервере — только в работающем api-1: `deploy.sh compose exec api-1 node dist/admin-create.js …` (не `compose run`: его вывод уходит в лог контейнера и Loki; ранбук — `infra/deploy/README.md`, «Админка») |
| Сиды каталога (плитки, категории, FAQ, тариф, настройки) | dev — `pnpm db:seed`; сервер, разово — `deploy.sh compose run --rm --no-deps migrate node dist/seed.js` |
| Аватары поставщиков Садовода | локально: `node apps/api/src/catalog-avatars.ts prepare sadovod/поставщики_садовод.xlsx sadovod/avatars`; сервер: `node dist/catalog-avatars.js apply /import` — сухой прогон, с `--apply` — загрузка и обработка; ранбук — `infra/deploy/README.md`, «Аватары поставщиков» |
| Импорт каталога из Excel (Садовод) | сервер: `deploy.sh compose run --rm --no-deps -v "$HOME/sadovod:/import:ro" api-1 node dist/catalog-import.js sadovod /import [--dry-run] [--limit N]`, после проверки — `… sadovod --publish` (ранбук — `infra/deploy/README.md`, «Импорт каталога»); dev, сухой прогон — `node src/catalog-import.ts sadovod ../../sadovod --dry-run` из `apps/api` с `DATABASE_URL` |
| Импорт новой партии с готовыми S3-фото | локальная подготовка — `node apps/api/src/catalog-import.ts prepare <collected.json> --images <s3-manifest.json> --categories <categories.json> --batch-id <id> --output <batch.json>`; сервер — `node dist/catalog-import.js batch /import/batch.json [--dry-run\|--limit N\|--publish]`; ранбук — `infra/deploy/README.md`, «Импорт новой партии» |
| Бюджеты размера Mini App (§5.3) | `pnpm size` (после `pnpm build`; конфиг — `apps/miniapp/.size-limit.ts`) |
| Lighthouse Mini App (§5.3) | `pnpm lighthouse` (после `pnpm build`; нужен Google Chrome; отчёты — `apps/miniapp/.lighthouse/`). Другой профиль — `LH_RTT_MS`, `LH_THROUGHPUT_KBPS`, `LH_CPU` |
| Общая корзина WB, ручная диагностика | `pnpm marketplaces:probe-basket /tmp/report.json` (ссылка через stdin); `PROBE_MODE=headless\|headed\|cdp\|cdp-headless`, инструкция — [отчёт](docs/stage-7/extensions.md) |
| Общая корзина WB, живой HTTP/подбор | `pnpm marketplaces:probe-basket-http /tmp/report.json` (ссылка через stdin); `PROBE_CATALOG=true` — текущий worker/каталог, PostgreSQL только read-only и временный префикс Valkey с очисткой. В отчёте только счётчики, инструкция — [отчёт](docs/stage-7/extensions.md) |
| Исследование маркетплейсов / нагрузка этапа 7 | Команды и ограничения — [ранбук](docs/stage-7/README.md); живые внешние пробы отдельно от CI |
| Контрактный тест paywall (§18.8) | `pnpm --filter @tema/api exec vitest run test/paywall.test.ts` |
| Токены → `theme.css` (§12) | `pnpm --filter @tema/ui-tokens gen` (проверка без записи — `node packages/ui-tokens/scripts/generate-css.ts --check`); как устроено — `packages/ui-tokens/README.md` |
| Стенд компонентов (Storybook) | `pnpm --filter @tema/ui storybook` → http://127.0.0.1:6006; сборка — `pnpm --filter @tema/ui build-storybook`. Контракт компонентов и историй — `packages/ui/README.md` |
| Эталоны и фикстуры для сверки (§18.3) | `pnpm --filter @tema/ui refs [-- <id> …] [--force] [--verify]` (P3 → sRGB, обрезка y < 376, в `packages/ui/visual/refs`), `pnpm --filter @tema/ui fixtures [-- <name> …]` |
| Замеры по скриншотам | `pnpm --filter @tema/ui measure -- <refId\|кадр.png> color\|row\|col\|bbox\|match\|gradient\|crop …` (координаты — CSS px от верха webview) |
| Визуальная сверка историй | `pnpm --filter @tema/ui visual:compare -- <storyId…>\|--all\|--list` (результаты — `packages/ui/visual/.output/<storyId>/review.png`); в Playwright — `pnpm --filter @tema/ui test:visual`. Критерий: p95 ≤ 2 CSS px и ≥ 95 % границ в допуске в обе стороны (пара — граница того же направления и полярности); цвет — `color` в `result.json` |
| E2E Mini App (Playwright) | `pnpm --filter @tema/miniapp test:e2e`: dev-сервер Vite с моком Telegram и подменённым API (`apps/miniapp/e2e/mock-api.ts`), установленный Chrome, кадр 390×719 @3x |
| Ретранслятор: локальный тест / проверка с VPS в РФ | `pnpm relay:test` / `infra/relay/check.sh` (ранбук — `infra/relay/README.md`) |
| Секреты | `pnpm secrets edit\|encrypt\|decrypt\|rotate\|check <staging\|prod>` (порядок — `infra/secrets/README.md`) |
| Проверка ключа S3 приложения (запись и удаление в `avatars/`) | `SOPS_AGE_KEY_FILE=<ключ age> sops exec-env infra/secrets/<env>.env 'node scripts/s3-check.ts <env>'` |
| Образы | `docker build -f infra/docker/Dockerfile --target <api\|bot\|worker\|caddy> .` |
| Деплой / откат | staging — автоматически из CI на push в `dev`; prod — автоматически после успешного CI на push/merge в `main`; Deploy (workflow_dispatch) — повтор/откат. На сервере: `deploy.sh deploy\|rollback\|status`; `infra` отключён для managed-БД (ранбук — `infra/deploy/MANAGED.md`) |
| Бэкапы | Managed-БД — резервные копии Timeweb и независимые зашифрованные дампы, настройка/восстановление ещё открыты (`infra/deploy/MANAGED.md`). `infra/backup/selftest.sh` и `install.sh --legacy-container` относятся только к прежней контейнерной БД |
| Мониторинг | проверка конфигов — `infra/monitoring/check.sh`; на сервере — `deploy.sh monitoring up -d\|ps\|logs` (ранбук — `infra/monitoring/README.md`) |

---

## Этапы и чек-листы
Этап **6 закрыт 01.10.2026**, базовая версия этапа **7 принята 02.10.2026 по решению заказчика** после успешного CI/деплоя и приёмки поиска по WB на staging. Заказчик подтвердил достаточную скорость, небольшой каталог принят как отложенная задача; Ozon и Маркет остаются отключёнными. Затем добавлены 7.9 (артикул, выкачен на staging) и 7.10 (корзина WB, выкачена и принята заказчиком 02.10.2026). Ограничения и неподтверждённые проверки сохранены в [основном отчёте](docs/stage-7/README.md) и [дополнениях](docs/stage-7/extensions.md). Пилот — этап **9**. Этап 5 не закрыт: живая проверка ЮKassa и канала возобновлена 02.10.2026; первая оплата, отмена автопродления, возврат и снятие доступа подтверждены, остальные сценарии открыты, см. ниже. Порядок: 0 → 1 → 2 → 3, дальше 4 и 5 (они частично параллельны 3) → 6 → 7 → 8 (качество поиска) → 9 (hardening/пилот).

### Этап 0. Фундамент (PLAN §3, §4, §13, §16)
- [x] 0.1 Монорепо pnpm + Turborepo по структуре §16:
  - `apps/`: miniapp, admin, api, bot, worker, web;
  - `packages/`: contracts, db, domain, platform, telegram, yookassa, ui-tokens, ui, config;
  - Biome, tsc 7 (+ TS 6 для инструментов), Vitest, `.env.example`, sops + age.
- [x] 0.2 `infra/compose.yaml` (dev): postgres 18, valkey 9 (AOF), imgproxy, nginx-imgcache, caddy.
- [x] 0.3 `packages/db`: kysely-ctl (миграции), kysely-codegen, базовая миграция `users` / `user_identities` (§9), сиды.
- [ ] 0.4 Ретранслятор на VPS в NL (§13.2):
  - Caddy `reverse_proxy https://api.telegram.org`, логи полностью выключены;
  - доступ: IP allowlist + секретный заголовок или mTLS;
  - `TG_API_ROOTS` с health-check и запасным ретранслятором.
- [x] 0.5 `apps/bot`: grammY + runner, long polling через `apiRoot`, `sequentialize`, `/start` отвечает. Отдельный тестовый бот.
- [x] 0.6 `apps/api`: Fastify, `/api/health`, `GET /api/v1/bootstrap` с проверкой initData (`@tma.js/init-data-node`), сессия в Valkey, upsert в `user_identities` (§6.1).
- [x] 0.7 `apps/miniapp`: React + Vite, старт по шагам 0–7 из §5.2 (инлайн `web_app_ready`, `setHeaderColor #8CFF8C`, `setBgColor`, `disableVertical`, `bindCssVars`), модуль `platform`, history-роутер с префиксами табов (§5.1).
- [ ] 0.8 Прод и staging:
  - Caddy TLS на `app.`, `admin.`, `<domain>`;
  - CI: независимые lint, typecheck, test (+ codegen:check), build (+ size-limit), E2E; Lighthouse — по артефакту build; все проверки обязательны перед образами и деплоем по SSH (§13.3). Разделено 01.10.2026 для `Re-run failed jobs`; общая установка Node/pnpm — `.github/actions/setup-node-pnpm`, порядок и команды rerun — `infra/deploy/README.md`;
  - WAL-G в S3 РФ;
  - Prometheus + Grafana + Loki + GlitchTip, внешний uptime;
  - api, bot и worker шлют ошибки в GlitchTip через Sentry SDK (§3, §13.4) [уточнить версию SDK]. Mini App — после решения о туннеле через `/api`: CSP `connect-src 'self'` (§13.1, §5.3).
- **Готово, когда:** бот через ретранслятор отвечает на `/start`; Mini App открывается в Telegram с хедером `#8CFF8C`; bootstrap возвращает пользователя; в логах NL нет токена.

### Этап 1. Каталог: данные, API, админка (PLAN §6, §9, §11)
- [x] 1.1 Миграции каталога: `categories`, `tiles`, `suppliers`, `supplier_categories`, `supplier_contacts`, `products` (`old_price_rub`, `is_hot`, `search_tsv`, `supplier_tsv`), `product_images`, `favorite_*`, `faq_items`, `app_settings`, `fx_rates`, `audit_log`, `admin_users`.
- [x] 1.2 `CatalogWriter` + `images.process`: sharp, ThumbHash, S3 РФ, пресеты imgproxy из §5.4, nginx-кэш и его прогрев.
- [x] 1.3 Поиск (§6.3): FTS `ru` + pg_trgm. `supplier_tsv` участвует только при наличии доступа.
- [x] 1.4 API каталога (§6.2):
  - tiles, categories, products (`sort=new|price_asc|price_desc`, cursor), promo, hot, product (`supplier {id,name}`), search, favorites (+ наборы id в bootstrap), faq;
  - suppliers с фильтром по категориям — только с доступом;
  - ответ 402 с данными для шторки оплаты;
  - кэш с версией (без пользовательских полей в общем кэше); rate limit по `users.id`.
- [x] 1.5 `fx.fetch`: курс ЦБ по KZT, `kzt_markup` (§8.5).
- [x] 1.6 Админка Refine:
  - вход argon2 + TOTP, роли, аудит;
  - CRUD категорий и плиток, поставщиков (аватар, описание, категории, контакты), товаров (цена и старая цена, Hot, фото через Uppy);
  - FAQ приложения, настройки (`app_settings`, тариф, `price_xtr = 299`).
- [x] 1.7 Сиды из TEXTS.md: плитки, FAQ приложения, тексты.
- [x] 1.8 Контрактный тест paywall (§18.8).
- [x] 1.9 Импорт каталога из Excel — Садовод (30.09.2026; PLAN §9 «Импорт из Excel»; загрузка — по ранбуку):
  - команда `catalog-import` в образе api: `src/catalog-import.ts`, модули `src/catalog/import/`. Книга читается своим небольшим модулем на `fflate` (`xlsx.ts`), правила — `sadovod.ts`, категории — `sadovod-categories.ts`, запись — `load.ts` через `CatalogWriter`;
  - решения заказчика 30.09.2026: 90 поставщиков «проверен перекрёстно», только Telegram-контакт, без цены — пропуск, из нескольких цен — наименьшая, категории грубо (подкатегория на вид товаров), товары черновиками, поставщики выключены, публикация — `--publish` после выборочной проверки;
  - [закон] не импортируются вейпы и электронные сигареты (15-ФЗ) и «копии брендов» (ст. 14.10 КоАП). Строки с контактами из текста удаляются (paywall, §6.2 п. 4);
  - повторный запуск идёт по `external_ref`, уникальность — миграция `20260930100000_catalog_import_refs`; фото — в `uploads/` и `images.process`;
  - сухой прогон по книге: 87 поставщиков, 6 306 товаров, 17 141 фото, 0 ошибок; тесты — `apps/api/test/catalog-import/`;
  - staging, 30.09.2026: загружено и по «ок» заказчика опубликовано (`--publish`) — 87 поставщиков, 24 новые подкатегории, 6 306 товаров, 17 141 фото, ошибок 0; папка импорта и лог с сервера удалены. Имена папок из macOS в NFD команда находит сама (исправление 345e240; до его выкатки четыре папки переименованы на сервере вручную);
  - обработка фото на staging — 5 ч 40 мин: до 21412e9 worker брал по фото раз в 2 с (пауза опроса pg-boss при ~1 с работы), после — подряд, пока есть очередь (`burstWhenReadyExceeds`); задачи импорта — с приоритетом ниже, чтобы фото модераторов не ждали (решение заказчика 30.09.2026).
- [x] 1.10 Повторяемый импорт выбранной партии с уже обработанными `images/` (02.10.2026, PLAN §9): JSON-пакет/отчёт, категории из данных, контакты любых поддерживаемых соцсетей, HEAD до записи, ready-фото/аватары через CatalogWriter, повтор без дублей и затирания модерации, публикация только выбранных товаров. Старый Excel-режим сохранён. Пять неоднозначных магазинов оставлены до проверки. PR #6 влит, CI/deploy `b93d67c` зелёные; на staging импортированы и опубликованы 45 магазинов/1 667 товаров, 9 466 ready-фото/45 аватаров. Метаданные, HTTP-фото и paywall проверены; приёмка заказчиком ожидается.
- **Готово, когда:** модератор заводит поставщика и товар с фото, API отдаёт их в пресетах, тест paywall зелёный.

### Этап 2. Дизайн-система (PLAN §12)
- [x] 2.1 `packages/ui-tokens`: все токены §12.1–12.6, включая вторую партию и режим без доступа → CSS-переменные и Tailwind `@theme`.
- [x] 2.2 `packages/ui`: компоненты §12.7 со всеми состояниями.
- [x] 2.3 Стенд Storybook + Playwright visual diff по методике §18.3: sRGB, обрезка y < 376, маска индикатора Home, прокрученные состояния.
- **Готово, когда:** оверлей со скриншотами расходится не больше чем на 1–2 px.

### Этап 3. Mini App (PLAN §2.2, §5)
Каждый экран делается в два шага. Сначала шаблон в `packages/ui/src/screens/<группа>` с экранной историей и сверкой всего кадра (README `packages/ui`, раздел «Экраны»). Потом маршрут в `apps/miniapp` с данными, тесты (`apps/miniapp/test`) и E2E (`apps/miniapp/e2e`). Экран читает параметры и search только через `useScreen` (`apps/miniapp/src/shell/screen-context.tsx`), а не хуками роутера: табы живут в `<Activity>`, и в скрытом табе хуки роутера вернули бы параметры активного.

Экранные истории — все сходятся (`visual:compare -- --all`, 0 FAIL):
- главная 9294, 9326, 9325, 9319; каталог 9297, 9328; категория 9298, 9299; список 9300, «Акции» 9318, шторка сортировки 9320; товар 9301, 9302, шторка контактов 9303; поставщики 9314, 9316, шторка категорий 9315, страница поставщика 9317; избранное 9295, 9321, 9322; профиль 9296; FAQ 9306–9313;
- 9298/9299 разошлись из-за прозрачности нав-бара: у конкурента α ≈ 0,975, у нас было 0,95, и текст под баром давал лишние границы. 9328 — из-за тени поля поиска. Оба токена поправлены по замеру (PLAN §12.1 `nav-bg`, §12.2 `shadow-input`).

- [x] 3.1 Каркас (`apps/miniapp/src/shell`; клавиатуру проверить на устройствах, §18.2):
  - BottomNav и табы на `<Activity>` со своими скролл-контейнерами;
  - сворачивающийся хедер главной (§5.1, 9325);
  - нав-бар над клавиатурой (9319);
  - z-index и слои шторок.
- [x] 3.2 Главная: с доступом (InfoCard + плитки) и без доступа (SubscribeCard + «Горячие предложения» + плитки **без замка**); поиск на месте (9319).
- [x] 3.3 Каталог, категория (с поиском), список со шторкой сортировки (9320), «Акции» (скидки, старая цена):
  - поиск на месте в каталоге и категории — `?q=`, как на главной (§19 п. 38). Ищем по всему каталогу, в категории шапка с «назад» остаётся [ждём скрин];
  - список — `/$tab/c/$categoryId/$subId`, «Все товары» — `$subId` = `$categoryId`. Порядок — `?sort=` («Новинки» по умолчанию в адресе не пишутся), шторка — `?sheet=sort`, открывается и закрывается заменой записи;
  - «назад» на экране стека ведёт к предыдущему экрану этого таба прыжком по истории (`useShell().back`). Если экран открыт по ссылке — к родителю;
  - `ProductCard` листает фото нативной прокруткой со scroll-snap, мышь — перетаскиванием. Фото — `<picture>` AVIF → WebP. Embla — только в галерее (§3, §5.3);
  - шторки — отдельным чанком `@tema/ui/sheets`, грузятся после показа экрана (Drawer не в чанке маршрута, §5.3).
- [x] 3.4 Товар: галерея Embla, PriceCard, описание, SupplierBlock. Шторка контактов, `openContact(type, value)`:
  - шаблон `ProductScreen` (9301, 9302, шторка поверх — 9303 — сходятся). Низ страницы товара на 53,67 длиннее, иначе 9302 не прокрутить на 437 [уточнить];
  - контакты — POST при открытии шторки `?sheet=contacts`, строка открывает контакт синхронно (`openContact`). Контакты не из Telegram — та же строка, подпись — тип [ждём скрин];
  - без доступа «Контакты» и «Ассортимент» открывают оплату, 402 контактов — тоже. «Ассортимент» с доступом ведёт на `/$tab/s/$supplierId`;
  - касание карточки товара грузит заранее чанк и данные товара (§5.3).
- [x] 3.5 Поставщики: FilterCard и шторка категорий с мультивыбором, список (виртуализация), страница поставщика:
  - шаблоны `SuppliersScreen` (9314, 9316, шторка поверх — 9315) и `SupplierScreen` (9317) сходятся. У 9316 строки идут сразу за строками 9314 (прокрутка 693,67). 9315 сверяется в окружении конкурента: список под шторкой не затемнён (`_fixtures/suppliers-9315.tsx`), экран над шторкой и нав-бар — под масками (§19 п. 39);
  - список — TanStack Virtual на скролле таба (`apps/miniapp/src/suppliers/virtual-rows.tsx`): в `ul` видимые строки и распорки, замеры строк хранятся по экземпляру экрана — после «назад» прокрутка точная. Страницы по 30, подгрузка при прокрутке;
  - фильтр — `?categories=` (корневые категории из bootstrap, ИЛИ), шторка — `?sheet=filter`. Решение заказчика 28.09.2026: чипы меняют черновик, список фильтрует «Применить», «Сбросить» снимает выбор в шторке; закрыли без «Применить» — напоминание (Toast) с той же кнопкой. С 30.09.2026 выбор применяется сразу — этап 6.3;
  - страница `/$tab/s/$supplierId`: шапка, «Контакты поставщика» — общая шторка `suppliers/SupplierContacts.tsx` (и на странице товара), «Избранное» — переключатель, вид нажатой — [ждём скрин];
  - закрыто доступом: без доступа (по данным старта или по ответу 402) экраны поставщиков показывают карточку подписки, её кнопка открывает шторку оплаты (`useShell().openPaywall`). Плитка «Поставщики» ведёт на экран; действия (контакты, избранное) при 402 открывают шторку сразу;
  - избранное товаров и поставщиков — один модуль `favorites/favorites.ts`. SupplierAvatar принимает источники `<picture>` AVIF → WebP (§5.3).
- [x] 3.6 Избранное: товары и поставщики, поиск, сортировка; бейдж = товары + поставщики:
  - шаблон `FavoritesScreen` (9295, 9321, 9322 сходятся): под табами — панель таба (`role="tabpanel"`) с сеткой, списком поставщиков, текстом состояния или, у поставщиков без доступа, карточкой подписки;
  - маршрут `/favorites`: таб — `?kind=suppliers` («Товары» в адресе не пишутся), «Найти в избранном» — `?q=` в выбранном табе (от 1 символа), порядок товаров — `?sort=`, шторка `?sheet=sort`; всё заменой записи. Счётчики табов и бейдж — из bootstrap. Товар и поставщик открываются в стеке таба (`/favorites/p/$id`, `/favorites/s/$id`), «назад» возвращает тот же таб;
  - списки — `/v1/favorites/{products|suppliers}`, страницы по 30, поставщики виртуализированы (`useVirtualRows`). Избранное пусто по данным старта — сразу «В избранном пока пусто», без скелетонов;
  - снятое в «Избранном» сердце оставляет карточку на месте до конца просмотра: её можно вернуть, сетка не сдвигается (решение заказчика 28.09.2026, §19 п. 45). Со следующего показа список показывает только то, что есть в наборе id bootstrap;
  - «Новинки» в избранных товарах — последние добавленные в избранное сначала (решение заказчика 28.09.2026, §19 п. 47): API сортирует по `favorite_products.created_at` со своим видом курсора, раньше было по дате публикации;
  - без доступа: товары — как обычно, у «Поставщиков» — карточка подписки (тексты 3.5), её кнопка — шторка оплаты; 402 на список — то же;
  - попутно (исправление 3.3): у поля поиска `maxLength` 100 — длиннее API отвечает 400, и экран показывал «Не удалось загрузить».
- [x] 3.7 Профиль (валюта RUB/KZT, курс), FAQ-аккордеон:
  - шаблоны `ProfileScreen` (9296) и `FaqScreen` (9306–9313: пункты раскрываются по одному, экран прокручен) сходятся. Строки «Настройки» и «FAQ» с иконками рисует шаблон — у приложения нет `lucide-react`. Низ FAQ — как у товара: +53,67 к каркасу, иначе 9313 не прокрутить на 1304 [уточнить]. Для загрузки FAQ — `AccordionItemSkeleton`;
  - «Профиль» (`/profile`): имя, @username и чип платформы — из bootstrap. Фото — какое стоит у пользователя в Telegram, хранится у нас (решение заказчика 28.09.2026, §19 п. 48): bootstrap отдаёт `identity.avatar` в пресете `avatar` и ставит задачу worker `avatars.fetch` (`apps/worker/src/avatars/fetch.ts`), если фото не проверяли неделю. Она берёт фото через Bot API и ретранслятор и кладёт в S3, в `avatars/` (§5.4, §10); нет фото — пустая заглушка, без инициалов. `photo_url` из initData не берём: он ведёт на t.me, CSP его не пропустит;
  - прежние фото удаляются (152-ФЗ, решение заказчика 28.09.2026): отпущенный ключ — новое фото, «фото нет», удаление пользователя — триггер БД ставит в `avatar_cleanup`, задача `avatars.cleanup` раз в 10 минут удаляет объект из S3, если на него больше никто не ссылается. Копии в imgcache — в своей зоне, 7 дней без запросов. Запись, очистка и триггер берут блокировку по ключу; обе гонки покрыты тестами (`apps/worker/test/avatars-cleanup.test.ts`);
  - валюта (§8.5): по умолчанию — рубль (решение заказчика 28.09.2026). Выбор сразу меняет `user.currency` в данных старта — цены на всех экранах пересчитываются без запросов. `PATCH /v1/me/settings` — по очереди (`scope`); не сохранилось — прежняя валюта и Toast (заглушка). Курс «1 ₽ = 5,94 ₸» — два знака; курса ещё нет — цены в рублях, переключатель показывает RUB и недоступен, строка-заглушка;
  - «Настройки» ведут на `/profile/settings` — пока только шапка C с «назад» (решение заказчика 28.09.2026), содержимое — этап 5.6; «FAQ» — на `/profile/faq`;
  - FAQ (`/profile/faq`): `GET /v1/faq`, ответы — абзацы и списки, раскрыто сразу несколько. При открытии все пункты закрыты (решение заказчика 28.09.2026, §19 п. 49). Бренд в ответах — «Корзина» (с 29.09.2026; до того в сидах стояли плейсхолдеры `{BRAND…}`, их заменила миграция `20260929100000_brand_tema`);
  - CSS удержан в бюджете: новые шаблоны берут существующие классы (14,96 КБ из 15).
- [x] 3.8 Ответ 402 открывает шторку оплаты (до этапа 5 — заглушка): одна шторка в каркасе (`shell/Paywall.tsx`) по `?sheet=payment` с любого экрана. Тариф, цены и способы — из bootstrap, кнопки способов пока без действия [этап 5.5].
- [x] 3.9 Производительность (§5.3). Решения заказчика 29.09.2026: у шторок свой бюджет 35 КБ; скелетон — как 9294; Lighthouse — профиль 4G + VPN; ранний bootstrap из шага 0. Замер после 3.9:
  - size-limit (`apps/miniapp/.size-limit.ts`, граф чанков — манифест Vite): старт /home — 140,9 КБ gz одним чанком (было 148,3 в 16), маршруты ≤ 14 КБ (бюджет 30), шторки — 32,0 (свой бюджет 35), `web-vitals` — 3,3, CSS — 14,4 (бюджет 15), HTML — 9,7 КБ без сжатия (бюджет 20). Главная — в основном чанке (`codeSplitGroupings: []`), старт — одним чанком (группа Rolldown `$initial`); сливать мелкие общие чанки маршрутов не стали: маршруты тянули бы чужой код;
  - скелетон главной в `index.html` (свой инлайн-CSS, без шиммера) поверх каркаса, уходит, когда экран получил данные старта (`src/shell/boot.ts`); CSS приложения — `preload`, stylesheet вставляет JS до первого рендера (`tooling/deferred-styles.ts`). Геометрию сверяет `e2e/boot.spec.ts`, цвета — `test/boot-skeleton.test.ts`;
  - bootstrap уходит из инлайн-скрипта шага 0 (initData из фрагмента URL), клиент API забирает ответ: холодный LCP −0,9 с;
  - CSS: тени — `@theme inline` (−0,4 КБ). Сузить сканирование Tailwind не дало ничего: истории — −0,03 КБ, а исключать неиспользуемые компоненты «Настроек» опасно — при подключении они молча остались бы без стилей;
  - слабые Android: `data-perf="low"` по UA (`src/platform/performance.ts`), правила — из токенов в `theme.css`: без свечений и blur шторки (`e2e/low-end.spec.ts`);
  - Lighthouse (`pnpm lighthouse`, `tooling/lighthouse.ts`): 4G + VPN (9 Мбит/с, RTT 70 + 100 мс), CPU — телефон среднего класса (множитель — индекс машины / 500), троттлинг применённый; bootstrap в замере — типичные 50 мс, медиана пяти прогонов (решение заказчика 29.09.2026: с p95 150 мс и по трём прогонам повторный LCP на раннере CI был 1493 мс при бюджете 1500): FCP 0,72 с, LCP 1,74 / 1,37 с, CLS 0, TBT 49 мс. Бюджет повторного LCP — 1600 мс с 29.09.2026 (решение заказчика: на раннерах CI медиана 1477–1507 мс, бюджет 1500 ронял сборку, PLAN §5.3);
  - RUM: `web-vitals` → `POST /api/v1/rum` (контракт `rum`) → `tema_rum_seconds` / `tema_rum_cls` на внутреннем `GET /metrics` API → Prometheus (задание `api`, `SCRAPE_API`);
  - CI: после сборки — size-limit, E2E Mini App (Chrome раннера) и Lighthouse; при падении — отчёты артефактом;
  - не сделано: persist публичных ответов Query (приём §5.3) [уточнить].
- **Готово, когда:** E2E проходят по экранам 9294–9326 и 9328, кроме «Настроек»; экранные истории проходят сверку §18.3; бюджеты §5.3 выполнены; проверено на матрице устройств (§18.2).
- **Закрыт 29.09.2026:** E2E Mini App — 38 из 38 (CI, run 36533653750); сверка `visual:compare -- --all` — 323 истории, 0 FAIL; бюджеты §5.3 (size-limit) и Lighthouse — в CI; заказчик проверил приложение в боте на своём устройстве. Полная матрица §18.2 (Android LOW, Telegram Desktop, Web A и K) — перед пилотом, пункт 8.7.

### Этап 4. Бот и доступ (PLAN §7, §8.1)
- [x] 4.1 BotFather: description, menu button (web_app, `?v=<build>`), команды `/start` и `/paysupport`, плейсхолдер загрузки:
  - описание (с числом поставщиков `{SUPPLIERS}`), короткое описание, команды `/start`, `/paysupport`, `/terms` и кнопку меню «Приложение» → `MINIAPP_URL` выставляет worker — задача `bot.profile_sync` (`apps/worker/src/bot/profile.ts`). Запуски: при старте релиза, раз в сутки, после правки профиля на странице «Бот». Пишет только отличающиеся поля;
  - включается флагом `BOT_PROFILE_SYNC` (он есть только в `compose.prod.yaml`): локальный worker с токеном staging-бота профиль не трогает;
  - у worker один клиент Bot API на процесс (`src/telegram.ts`), им пользуется и `avatars.fetch`. Правило видимости каталога перенесено в `@tema/db`, чтобы числа в текстах бота совпадали с Mini App;
  - руками в BotFather — имя, аватар, экран загрузки и Main Mini App (включаем, как у конкурента 9457 — решение заказчика 30.09.2026). Ранбук — `infra/deploy/README.md`, «Бот в BotFather».
- [x] 4.2 `bot_texts` и `bot_assets` из TEXTS.md, кэш `file_id`, HTML-шаблоны:
  - реестр текстов — `packages/telegram/src/bot-texts.ts`: ключ, формат (HTML Telegram или простой текст), лимит, плейсхолдеры, слот баннера, текст по умолчанию. В `bot_texts` — только правки админки, «Сбросить» их удаляет;
  - проверка HTML Telegram (`html.ts`): теги и атрибуты Bot API, вложенность, сущности, длина без разметки. Admin API проверяет текст до записи с самыми длинными значениями плейсхолдеров;
  - тексты по умолчанию — TEXTS.md с решениями 29.09.2026: бренд «Корзина», B4 — промо без скидки с «Подписка — {PRICE}», числа `{SUPPLIERS}` и `{PRODUCTS}` из каталога с округлением вниз, без конкурсов. B1, статус в триале и без доступа, инвайт, ответы поддержки, `/paysupport`, `/terms`, подписи команд — наши заглушки;
  - баннеры `bot_assets` — слоты B1 и B4 (1:1), B3 (16:9). Загрузка — как у картинки плитки (`images.process`, цель `bot_banner`), новый баннер сбрасывает кэш `file_id`. Пока баннера нет, сообщение уходит текстом (решение 29.09.2026);
  - админка — страница «Бот» (admin и moderator); `{SUPPORT}` — поле в «Настройках», временно `@noobmaster_rus`.
- [x] 4.3 Атомарный старт триала на `/start`, `access_until`, `access.recompute`, `notifications_sent`:
  - `apps/bot/src/trial.ts`: `UPDATE … WHERE trial_started_at IS NULL` — двойной `/start`, даже одновременный, даёт один триал и одно B1. В той же транзакции: `access_state = 'trial'`, B1 в outbox с учётом, `bot.faq` через `faq_delay_s`;
  - `apps/bot/src/users.ts`: пользователь по апдейту (как bootstrap, с гонкой). Первый `/start` — `bot_started_at`, любой личный апдейт снимает `bot_blocked_at`;
  - `access.recompute` (worker, `src/access/recompute.ts`): по событию и раз в 5 минут; доступ по `resolveAccess` (@tema/domain), при потере — B4 один раз на окончание доступа;
  - миграция `20260929130000_access_state_backfill`: триалам, выданным на staging SQL-запросом, — `access_state = 'trial'`, иначе их окончание не заметили бы;
  - `notifications_sent` — в 4.6.
- [x] 4.4 Сценарии B1–B4, callback-кнопки «Профиль» и «Тех поддержка», `my_chat_member`:
  - обработчики — `apps/bot/src/bot.ts`, данные — `actions.ts`: только в личке, бот меняет данные и ставит сообщение в outbox, сам отвечает только `answerCallbackQuery`. `/start` — upsert и триал (B1), иначе B2 с доступом или B4 без него; `/paysupport`, `/terms`; «Профиль» → B2, «Тех поддержка» → контакт, незнакомая кнопка — только ответ на callback;
  - ответы на `/start`, кнопки и команды — без учёта в `notifications_sent`: на каждое нажатие свой ответ. B4 на `/start` — обычный ответ, учёт — у B4 по окончании доступа (4.3);
  - дедупликация апдейтов — первой, до `sequentialize`: `tg:update:<id>` в Valkey (`SET NX EX`, сутки); Valkey недоступен — обрабатываем;
  - `my_chat_member` в личке: kicked → `bot_blocked_at`, member → сброс;
  - боту теперь нужны `DATABASE_URL` и `VALKEY_URL` (`src/deps.ts`: пул БД, pg-boss только для постановки, iovalkey), `MINIAPP_URL` бот не читает — кнопки строит worker.
- [x] 4.5 Закрытый канал: инвайт с `member_limit=1`, revoke после входа, кик через unban:
  - канал — `TG_CHANNEL_ID` у bot и worker (staging — частный канал -1003772043383, prod — -1004495486640); не задан — задачи канала ждут в очереди. Ранбук — `infra/deploy/README.md`, «Закрытый канал»;
  - `channel.invite` (worker, `src/channel/invite.ts`): ставят старт триала (в его транзакции) и `access.recompute` при появлении доступа. Под блокировкой строки `users` — доступ есть, в канале нет → ссылка на одного без срока, строка `channel_invites` и сообщение `invite` в outbox с учётом; повтор задачи берёт открытую ссылку. Имя ссылки — `users.id` без дефисов (у Telegram до 32 символов);
  - `channel.revoke`: бот по `chat_member` (вход по ссылке, созданной им) ставит задачу, worker отмечает `used_by`/`used_at` и отзывает ссылку. Ссылки администраторов не трогаем, вошёл не тот — предупреждение;
  - `channel.kick`: `access.recompute` при потере доступа. Под той же блокировкой перепроверка доступа, отзыв открытых ссылок, `unbanChatMember` без `only_if_banned`; владельца и администраторов не удалить — предупреждение;
  - права бота — при старте worker (лог), смена прав — `my_chat_member` канала в логе бота. Методы канала — `MessengerBot` (@tema/platform), реализация — `telegramMessenger` в `@tema/telegram/bot-api`;
  - доступ под блокировкой — `apps/worker/src/access/sources.ts` (общий для пересчёта и канала; подписки добавит 5.1). Миграция `20260929140000_channel_invites`.
- [x] 4.6 Общий лимитер отправки в Valkey, `outbox.dispatch`, `bot.faq` через 660 с:
  - все сообщения бота отправляет worker (решение 29.09.2026): бот и worker ставят задачу `outbox.dispatch` через `enqueueOutbox` (`packages/db`) в той же транзакции, что и изменение. Уведомления с учётом — строкой `notifications_sent` (B1 `trial`, B3 `faq`, B4 — конец доступа, инвайт — ссылка): второй раз не ставятся;
  - очередь с NOTIFY будит worker сразу; опрос раз в секунду. Сообщения одному пользователю — по одному и по порядку (группа `users.id`), одному пользователю — одно сообщение на транзакцию. Исправлено 29.09.2026: одна выборка — пачка до 4 с исходом по каждой задаче (`perJobResults`, свой срок попытки), id задачи — `uuidv7()` из БД; четыре параллельных выборщика pg-boss отдавали сообщения одного пользователя двум сразу (тест `outbox-queue.test.ts`);
  - `src/bot/outbox.ts`: текст с правками админки, плейсхолдеры из БД, клавиатуры (`packages/telegram/src/bot-keyboards.ts`), баннер из S3 (первая отправка) или по `file_id`. Исходы: 403 — `bot_blocked_at`, отложенные такому пользователю не шлём; «chat not found» — отказ; 429 и занятый лимитер — повтор pg-boss; исчерпанные повторы — `failure`;
  - лимитер (`packages/telegram/src/send-limiter.ts`): Lua в Valkey — 25 в секунду, 1 в секунду в чат; ответы не ждут, отложенные оставляют запас транзакционным;
  - `bot.faq`: B3 в одной транзакции с `users.faq_sent_at` — ровно один раз;
  - auto-retry (429, 5xx) перенесён в `@tema/telegram`, общий для бота и worker.
- **Готово, когда:** выполнен пункт 9 из §18, триал и FAQ приходят, по окончании доступа — B4 и кик из канала.
- **Закрыт 29.09.2026:** живая проверка на staging (деплой a45282c, CI run 36557229235) по §18 п. 9: двойной `/start` — один триал и одно B1; блокировка и разблокировка бота; B3 ровно один раз; по окончании доступа — одно B4 и удаление из канала. Канал (§18 п. 7): ссылка приходит после B1, после входа отзывается. «Оплата → снова вход» — на этапе 5. Прод-канал -1004495486640 («Корзина канал», частный): прод-бот — администратор с правами на ссылки и удаление участников (проверено через Bot API 29.09.2026).

### Этап 5. Платежи и «Настройки» (PLAN §8, §6.2)
- [x] 5.1 Модель подписок и платежей (§9), стейт-машина, `applyPayment` по `metadata.payment_row_id`, конфликт провайдеров:
  - миграция `20260929150000_billing`: `subscriptions`, `payments`, `payment_methods`, `refunds` (согласия, документы, журнал вебхуков — 5.2). Одна подписка с автопродлением на пользователя — частичный UNIQUE; FK на `users` — RESTRICT (платежи храним 5 лет). Подписки меняются только под блокировкой строки `users`. Вид уведомления `b6`, слот баннера `b6`;
  - доступ — триал и живые подписки, один запрос `loadAccessSources` (@tema/db) для API (bootstrap, paywall, админка), `/start` бота и worker. Запас на продление (решение 29.09.2026): у подписки с автопродлением доступ до исхода списания, не дольше 24 ч после конца периода (`RENEWAL_GRACE_MS`); в bootstrap `access.until` — с запасом, даты на экранах — без. `access.recompute` переводит отжившие подписки в `expired`, обход ищет и их;
  - правила — `@tema/domain` `subscription.ts`: `decideSucceededPayment` (новая, продление, повторное оформление с конца периода, дубль, конфликт провайдеров → +период без автопродления), `periodEndAfterRefund`, `billingStatus` (одна функция для B2 и «Настроек»);
  - `applyPayment` — `apps/worker/src/billing/apply-payment.ts`: блокировки users → payments → подписки, повтор ничего не меняет, ошибка данных — отказ в лог без исключения, дубль — `duplicate` и строка `refunds` (запрос в ЮKassa — 5.2), `access_state` в той же транзакции. Вызывающих пока нет — вебхук и сверка в 5.2, Stars в 5.4;
  - B6 [9290] — одним сообщением: `channel.invite` с `b6_payment_id` кладёт ссылку внутрь B6 и закрывает учёт ссылки (`covers` в outbox). Человек в канале, канал не задан или Telegram не ответил — B6 без ссылки (`b6.no_link`), ссылка позже;
  - B2 подписки: `b2.paid` — 9291 1 в 1, заглушки `b2.paid_no_renew` и `b2.past_due`. По умолчанию [уточнить]: цена фиксируется при оформлении, B6 — на первую, повторную и ручную оплату, не на автопродление (§19 п. 51–52).
- [x] 5.2 ЮKassa в тестовом магазине (код и тесты; живая проверка в тестовом магазине — после ключей, §18 п. 5):
  - email и согласия (`checkout-data`, `consents`);
  - платёж и редиректор `/pay`, сообщение B5 с сырой ссылкой и кнопкой «🔁 Обновить ссылку»;
  - вебхуки (IP allowlist + GET), сверки, дубли, возвраты.
  - сделано:
    - согласия и документы (миграция `20260929160000_billing_consents`, черновики документов [уточнить]);
    - клиент `@tema/yookassa` с подменным сервером для тестов;
    - `POST /v1/billing/checkout` и редиректор `/pay/checkout` (подписанный токен, строка при переходе);
    - вебхук `/api/webhooks/yookassa`;
    - бот: «Оплата РФ картой» → B4a или B5 через `yookassa.create_link`, «🔁 Обновить ссылку» с цепочкой `superseded_by`;
    - worker: `process_event`, сверки раз в 2 минуты и раз в сутки;
    - переменные `YOOKASSA_*` в `compose.prod.yaml` и `infra/secrets/README.md`.
  - возвраты: задача `billing.refund` (строка с ключом и чеком), `applyRefund` под блокировкой `users` (полный возврат — откат периода и пересчёт доступа, дубль — без отката), `refund.succeeded` из кабинета ЮKassa — строка `external`;
  - админка: на карточке пользователя — подписки, платежи с кнопкой «Вернуть», согласия; «продлить» — [уточнить].
- [x] 5.3 Автопродление: `charge_due`, повторы D+1/3/5, жёсткие и мягкие отказы, отказ от автосписаний по 376-ФЗ:
  - `billing.charge_due` (одна задача за раз, раз в 10 минут, `apps/worker/src/billing/charge.ts`): строка `renewal` до запроса; запрос — под блокировкой `users` сразу после проверки способа оплаты (376-ФЗ); исход — `applyPayment`. Своевременное продление — ровно с конца периода;
  - отказы — `renewalDeclined` по правилам `@tema/domain` (`renewal.ts`):
    - мягкий — `past_due`, D+1/3/5 через `next_charge_at`, доступ до исхода последней попытки, B8 `b8.retry`;
    - `internal_timeout` — через 5 минут молча;
    - жёсткий или четвёртый — способ `invalid`, подписка `expired`, B8 `b8.stopped` с кнопками оплаты вместо B4, удаление из канала;
    - миграция `20260929170000_b8_notifications` — учёт B8;
  - API: `GET /v1/billing` (статус «Настроек» той же `billingStatus`, что B2) и `POST /v1/billing/autorenew` — «Отменить подписку» (ЮKassa: `revoked_by_user`, `consent_revocations`; Stars — 409 до 5.4);
  - B7 (за 24 ч до списания) не сделано — по умолчанию выключено (§19 п. 7).
- [x] 5.4 **Архив: Stars убраны из покупки 01.10.2026 (PLAN §19 п. 60).** Ниже — история реализации; обработка уже совершённых платежей, возвраты и сверка сохранены. Живая проверка Stars отменена. Историческая реализация (299 ⭐): `createInvoiceLink`, `pre_checkout` под advisory lock, `successful_payment`, апдейт `subscription`, возвраты, сверка (код и тесты; живая проверка на staging-боте с ценой 1 ⭐ — §18 п. 6):
  - счёт — `createStarsInvoiceLink` (`packages/telegram/src/stars.ts`, вход `@tema/telegram/bot-api`): подписка на 30 дней в XTR, payload `sub:<users.id>:<нонс>`; выписывают API (`POST /v1/billing/stars/invoice`, Bot API через ретранслятор по `TG_API_ROOTS`, лимит по `users.id`) и worker — url-кнопка под B4 и B8 (счёт не создался — шторка оплаты);
  - бот: `pre_checkout_query` сам, под advisory lock (свой счёт, флаг, цена, подписка с автопродлением, резерв на 10 минут; счёт известной подписки — всегда ok; сбой — отказ); `successful_payment`, `refunded_payment`, `subscription` — в `webhook_events` и `stars.process_event`;
  - worker (`src/billing/stars.ts`): оплата → `applyPayment` (продление по `invoice_payload`, повторное оформление старым счётом, конфликт — `stars.cancel` в той же транзакции), возврат → `applyRefund` (мимо нас — `external` и `stars.cancel`), `subscription` → флаг автопродления, при конфликте — сообщение `stars_conflict`; `stars.cancel` — `editUserStarSubscription`; `stars.reconcile` раз в сутки от `app_settings.stars_transactions_offset` (миграция `20260929180000_stars_reconcile`), старые резервы — `canceled`;
  - `billing.refund` — общий для ЮKassa и Stars (`src/jobs/billing.ts`): Stars — возврат, затем отмена продления; «Отменить подписку» для Stars — флаг и `stars.cancel` вместо 409;
  - тексты отказов pre_checkout, описание счёта и `stars.conflict` — наши заглушки (TEXTS.md).
- [x] 5.5 Шторка оплаты в Mini App [решение 11]:
  - шторка и оплата — отдельный чанк `apps/miniapp/src/shell/PaywallContent.tsx` (2,7 КБ gz; каркас держит только признак «открывали», экраны без доступа грузят её заранее — `preloadPaywall`), действия — `shell/paywall-actions.ts`; старт — 141,6 КБ gz;
  - карта: ссылка редиректора заранее, по тапу `openLink` синхронно из кэша запросов; нет данных для чека — форма email и согласий (`checkout-data`), затем ссылка; после возврата из браузера — обновление bootstrap;
  - после начатой оплаты — bootstrap при возврате в приложение (`visibilitychange`, `miniApp.isActive`); доступ появился — шторка закрывается;
  - оферта и политика — на лендинге `<APP_DOMAIN>` (`shell/legal-links.ts`), ссылка на оферту — и в заметке [закон]; подписи галочек = `CHECKOUT_CONSENT_TEXTS`; уведомления об исходе — Toast (заглушки, TEXTS.md);
  - тесты — `test/paywall.test.tsx`, E2E — `e2e/paywall.spec.ts` (dev-мок Telegram закрывает окно счёта с исходом из sessionStorage `tema:dev-invoice-status`).
- [x] 5.6 Экран «Настройки» во всех состояниях (9305, 9327 и выведенные по §8.1), `/v1/billing`, «Отменить подписку» с учётом провайдера:
  - шаблон `SettingsScreen` (`packages/ui/src/screens/profile`), экранные истории 9305 и 9327 сходятся (9305: p95 1,0, 99,9 % / 97,4 %; 9327: p95 0,67, 99,9 % / 98,2 %); триал, без автопродления, `past_due`, Stars, загрузка, ошибка — истории без эталона [ждём скрин];
  - экран `/profile/settings`: статус — `GET /v1/billing`, карточку собирает `profile/billing-view.ts` (дата по Москве без «г.», «N дней», цена в ₽ или ⭐), чипы триала и `past_due` — заглушки;
  - «Отменить подписку» — шторка подтверждения `ConfirmSheet` (`?sheet=cancel`; решение заказчика 29.09.2026), затем `POST /v1/billing/autorenew` — провайдера учитывает сервер (ЮKassa — запрет в БД, Stars — `stars.cancel`); ответ сразу в карточке, сбой — Toast;
  - маршрут «Настроек» — 6,2 КБ gz, шторки — 32,6 из 35, старт — 142,2; тесты `test/settings-page.test.tsx`, E2E — `e2e/profile.spec.ts`.
- [x] 5.7 Лендинг на `<domain>`: тарифы, оферта, политика ПД, контакты. `legal_documents`:
  - решения заказчика 29.09.2026: страницы отдаёт API из БД, лендинг минимальный; тексты документов составляем сами по образцам;
  - `apps/api/src/landing`: `/` — сервис, тариф из `plans` (бесплатный месяц, оплата только картой), что даёт подписка, контакты и реквизиты, кнопка «Открыть в Telegram» (`getMe` кэшем, не ждёт Bot API); `/offer` — оферта и условия автоплатежей (`#autopay`), `/privacy` — политика и согласие (`#consent`), действующие редакции `legal_documents`. Без скриптов, стиль по хэшу в своём CSP, кэш 5 минут, staging — `noindex`;
  - документы — первоначальная редакция `2026-09-29` (миграция `20260929190000_legal_documents_v1`, архив): оферта, условия автоплатежей, политика ПД и согласие отдельным документом. Действующая редакция с оплатой только картой — `2026-10-01.card-only` (6.13 ниже); прежние редакции и согласия сохраняются;
  - редакция `2026-09-29.2` (миграция `20260929200000_legal_documents_v2`; данные и решения заказчика 29.09.2026): реквизиты ИП Козлова А. А. — ИНН, ОГРНИП, адрес без номера квартиры, email; хостинг-провайдер — ООО «ТАЙМВЭБ.КЛАУД» (Timeweb Cloud); видимые пометки в политике сняты, срок журналов — без числа. На лендинге — те же реквизиты (`REQUISITES`). Вычитка юриста — [уточнить у юриста] (PLAN §19 п. 54);
  - Caddy: сайт `<domain>` — `/`, `/offer`, `/privacy` в API, остальное — `apps/web/public` (`robots.txt`); dev — `https://localhost:8443`.
- **Готово, когда:** выполнены пункты 5 и 7 из §18. Пункт 6 (Stars) отменён заказчиком 01.10.2026.
- **Живая проверка возобновлена 02.10.2026:** магазин в кабинете теперь «Корзина Маркет», боевые ключи проверены и уже установлены на staging; API магазина — `enabled`, `test=false`. До оплаты фискализация была выключена; заказчик разрешил контрольные 499 ₽ с последующим подключением чеков. **Первая реальная оплата подтверждена:** 499 ₽, GET ЮKassa и БД — `succeeded`, одна подписка на 30 дней до 01.11.2026, доступ `paid`, карта сохранена, вебхук обработан, B6 отправлено, инвайт использован оплатившим пользователем и отозван. **Затем по отдельному выбору заказчика отменены автопродление и выполнен полный возврат 499 ₽:** штатные API, worker и `refund.succeeded`; независимый GET возврата — `succeeded`. Отмена идемпотентна, способ оплаты `revoked_by_user`, будущего списания нет; после возврата платёж `refunded`, подписка `expired`, доступ `inactive`, B4 отправлено, пользователь удалён из канала без бана, открытых инвайтов 0. Проверены `/billing`, публичный товар и 402 на страницу/контакты поставщика. **Во время теста фискализация активировалась:** повторный `/me` — `fiscalization_enabled=true`, провайдер `evotor`; чек возврата зарегистрирован с фискальными реквизитами. Чека прихода для исходной оплаты в API пока нет, доставка на email не подтверждена. Живое продление/отказ, аварийные сценарии и повторный вход после новой оплаты остаются открытыми; этап 5 не закрыт. Stars (п. 6) отменены решением заказчика 01.10.2026; этап 6 закрыт 01.10.2026. Подробности — [.claude/memory/current-progress.md](.claude/memory/current-progress.md).

### Этап 6. Экраны по новым референсам (PLAN §2.2 «[ждём скрин]»)
Кадры — `baza_competitor/IMG_9437–9469` (9456 нет; 9447, 9468, 9469 — sRGB, остальные Display P3). Решения заказчика 30.09.2026: удержание 9442 («Мы вас очень ценим», своя цена) не делаем; фильтр поставщиков применяется сразу; Main Mini App включаем; «ТОП поставщики недели» — флаг в админке, без доступа — карточка подписки в блоке; старая цена — только в «Акциях»; FAQ на главной — тот же список; блоки главной — и с доступом; «ТОП товары недели» — товары Hot.
- [x] 6.1 Бот (9437–9439, 9465–9467):
  - B5 — 9467 целиком: оферта и «политика ОПД» ссылками, сумма продления `{AMOUNT}` этого платежа («499 руб.»). Срок — «в течение часа», а не «10 минут»: неоплаченный платёж картой ЮKassa отменяет через час, раньше продавец не может (PLAN §8.3 п. 3, §19 п. 12);
  - «🔁 Обновить ссылку» — новая ссылка в том же сообщении: бот передаёт id сообщения (`edit_message_id`) в `yookassa.create_link`, worker правит B5 (`editTelegramMessage`); сообщения нет — новое (§8.3 п. 4). «Оплата РФ картой» — каждый раз новое сообщение, как у конкурента;
  - «Профиль» после отмены — 9465 (`b2.paid_no_renew`: «Дата следующего списания: --- UTC»), «Тех поддержка» — 9466 с клавиатурой 1+2 (`support`).
- [x] 6.2 «Настройки» и отмена подписки (9440–9444):
  - «Отменить подписку» → шторка «⚠️ Уверены, что хотите уйти?» [9441] (`ConfirmSheet`, `?sheet=cancel`): «👉 ОСТАВИТЬ ДОСТУП» закрывает её, «Всё равно отменить» — `POST /v1/billing/autorenew` и итог «Автопродление отключено» [9443] (`SuccessSheet`, `?sheet=cancelled`) поверх экрана в новом состоянии. Удержание 9442 не делаем;
  - после отмены [9444]: «Доступ активен» на месте цены (`headline`, шаг строк 31 — lh `price-lg`), «Не запланировано», плашка «Доступ сохранится до …». Кнопки «Возобновить» у конкурента нет. Низ «Настроек» +53,67, как у товара и FAQ: иначе 9444 (прокрутка 10) не прокрутить;
  - шторки отмены — вариант `confirm` у BottomSheet (свой фон `sheet-confirm`, заголовок `confirm-title`), PrimaryButton `success`, SecondaryButton `confirm`; токены третьей партии (`thirdBatchColors`, `thirdBatchTypeStyles`, `glow-success`) — PLAN §12;
  - сверка: 9440, 9444, шторки 9441 и 9443 отдельно и поверх экрана — OK (9441: p95 1,89 / 1,67, 95,9 % / 96,7 %: эмодзи 👉 в Chrome мельче, чем в WebKit, — текст кнопки левее на 2,67); триал, `past_due`, Stars — по-прежнему без кадра.
- [x] 6.3 Фильтр поставщиков (9445–9446):
  - выбор применяется сразу (решение заказчика 30.09.2026, §19 п. 34): чип шторки меняет `?categories=`, шторка остаётся открытой, список под ней уже отфильтрован. «Применить», черновик и Toast «Фильтр не применён» убраны. «Сбросить» — пилюля справа от заголовка шторки, пока есть выбор, и последний чип карточки;
  - карточка с выбором [9446]: «N выбрано», «Поставщики с товарами выбранных категорий», чипы выбранных категорий (`type-faq-q`, без тени). Шторка [9445]: подзаголовок «N выбрано», выбранный чип — синий (`recipe-choice-chip-selected`), «Сбросить» — `reset-pill-*`, `type-row-value`. У BottomSheet — слот `action`: кнопка свисает под строку заголовка, шапка не растёт. `footer` шторки и кнопки `sheet` удалены;
  - сверка: 9445 (шторка и экран) — 96,0 % / 99,1 %, экран 9446 — 98,6 % / 97,4 %, карточка 9446 — 100 % / 95,0 % (заливка чипов у эталона к правому краю светлее на 3–4 уровня). Харнесс ищет `data-visual-scroll` и в портале: шторка рендерится в body;
  - CSS: утилиты `type-*` больше не читают переменные калибровки — стенд перекрывает их правилами по классу (`packages/ui/src/styles.css`, PLAN §12.3). CSS приложения — 14,93 → 14,05 КБ из 15.
- [x] 6.4 «Новый Год» и заголовки списков (9447–9448, 9460, 9464):
  - заголовок списка — название подкатегории, у «Все товары» — название категории (решение заказчика 30.09.2026, 6ce3bd1);
  - экранные истории: категория «Новый Год» [9447] («Все товары» и «Аксессуары» без картинки) — 99,9 % / 99,9 %, список «Аксессуары» [9448] (фикстуры `product-acc-1…3`, у двух карточек по 2 фото) — 99,2 % / 99,7 %. 9460 и 9464 — та же вёрстка списка, отдельных историй нет.
- [x] 6.5 Главная ниже плиток (9451, 9453–9455):
  - блоки под карточкой — и с доступом, и без (решение заказчика 30.09.2026): «ТОП товары недели» [9451] → плитки → «ТОП поставщики недели» [9453] → FAQ [9454]. Блок — `HomeSection` (пилюля `recipe-hot-badge-lg` со звездой или коробкой, заголовок `section-title`, шеврон); HotOffersCard удалён. С доступом плитки ушли ниже первого экрана — место блоков [уточнить] (PLAN §19 п. 55);
  - «ТОП товары недели» — товары Hot (`/v1/hot/products`) в `HotCarousel` с полосой прокрутки (`scroll-track`, `scroll-thumb`), у карточек нет Hot. У названия всегда место под 2 строки, скелетоны карточек — в тех же боксах: блок не меняет высоту, когда приходят товары (было 299 → 315–329, плитки съезжали);
  - шеврон — «Горячие предложения» `/$tab/hot` [9455]: `GET /v1/hot/list` (сортировки «Акций», пресет `card`), пусто — заглушка `hotEmpty`. Список открывается в текущем табе, у конкурента — в «Каталоге» [уточнить] (§19 п. 57);
  - «ТОП поставщики недели» — флаг `suppliers.is_top` (миграция `20261001100000_supplier_top`, индекс `suppliers_top_idx`); в админке — переключатель «ТОП недели», метка и фильтр. `GET /v1/suppliers/top` — до трёх видимых в порядке списка, только с доступом (`TopSuppliersResponse`, кэш — запись на версию каталога). Без доступа или по 402 — в блоке карточка подписки экранов поставщиков (заголовок серый, `home-section-muted`), её кнопка открывает шторку оплаты; пусто или сбой — блока нет;
  - FAQ — пункты FAQ приложения, `Accordion variant="home"` (вопрос `faq-q-home`), ответы — общий `ui/faq-answer.tsx`. Строки поставщиков и Accordion — ленивый чанк `screens/home/home-blocks.tsx` (12,3 КБ): без него старт был 153,66 КБ при бюджете 150;
  - скелетон `index.html` — с заготовкой блока «ТОП товары» (плитки с 708,13), `e2e/boot.spec.ts` сверяет и блок. E2E без доступа ищут кнопку «Оформить подписку» в своей карточке: на главной их теперь две;
  - сверка: 9451 — 98,5 % / 99,7 %, 9453 — 99,2 % / 98,8 % (ниже шапки блока — маска: у конкурента там замок), 9454 — 99,9 % / 99,7 %, 9326 с новым блоком — 98,5 % / 99,3 %, «Горячие предложения» 9455 — 98,3 % / 99,8 % (фикстуры `product-hot-1…4`); `visual:compare -- --all` — 346 историй, 0 FAIL. E2E — 44 из 44;
  - бюджеты §5.3: старт — 144,06 КБ gz из 150, CSS — 14,23 из 15, шторки — 32,77 из 35, маршрут `/$tab/hot` — 2,97, HTML — 10,06 КБ.
  - исправление CI 01.10.2026 (run 36784376073): E2E скелетона упал на высоте блока — разница 0,515625 CSS px при допуске 0,5. Высота скелетона и начало плиток теперь учитывают cap-высоту системного шрифта (`price-sm` 21/800), а не фиксированный замер на macOS. Добавлен E2E с другим шрифтом: старый код падает, исправленный проходит; допуск не изменён. Локально: E2E 45/45, тесты Mini App 416/416, lint, typecheck, build и size — зелёные. В CI run 36862940634 E2E 45/45 — зелёные.
  - исправление CI 01.10.2026 (run 36860966750): тест главной с доступом ждал заголовок FAQ, но проверял вопрос до отрисовки ленивого `FaqList`. Оба теста режимов доступа теперь ждут вопрос; тест с доступом также ждёт данные товаров. При временной задержке загрузки `FaqList` на 1 секунду старый тест падает с ошибкой CI, исправленный проходит; задержка убрана, код приложения не менялся. Локально: тесты Mini App 416/416, lint и typecheck Mini App — зелёные. В CI run 36862940634 тесты прошли.
  - CI 01.10.2026 (run 36862940634) упал только на Lighthouse: повторный LCP — 1606 мс при бюджете 1600 (пять прогонов: 1592, 1612, 1594, 1634, 1606); cold LCP — 2132 из 2500, остальные метрики в бюджете. Lint, typecheck, тесты, codegen:check, build, size и E2E прошли. Проверки разнесены по джобам (см. 0.8 и PLAN §13.3), сохранение скрытой `.lighthouse` исправлено; бюджет LCP не менялся. Локально: actionlint, lint, typecheck, build, size, проверки Node-бандлов и sops — зелёные; E2E 45/45 прошли при отсутствующем dist (проверка независимости от build); Lighthouse — cold LCP 1788 мс, warm 1420. Новый workflow проверен на GitHub: run 36867062649 успешно прошёл все проверки, сборку образов и деплой staging.
- [x] 6.6 Поиск (9458–9459, 9461):
  - пустая выдача поиска товаров — «Товары не найдены», как у конкурента [9461] (главная, каталог, категория, «Товары» в «Избранном»); у избранных поставщиков — своя заглушка «Поставщики не найдены». В каталоге текст — cap 198, 125,67 под полем (было на высоте пустого «Избранного»); на главной и в категории место прежнее [уточнить];
  - экранные истории: пустая выдача каталога с клавиатурой [9461] — 100 % / 100 % (`compareOnly` над клавиатурой, как у 9319), поиск на главной без клавиатуры [9459] — 99,0 % / 99,9 %: ряд 2 с 470,33, названия в две строки (фикстуры `product-search-9459-1…4`). 9458 — тот же кадр, что 9319, отдельной истории нет.
- [x] 6.7 Страница поставщика: «Избранное» нажато (9462–9463):
  - нажатая «Избранное» [9462] — сердце залито `icon-muted` (`fill="currentColor"` у иконки SupplierAction), фон и рамка кнопки те же;
  - шапка без описания [9462] — на 42 короче, а не на весь блок описания: зазор 13,77 под аватаром остаётся (снизу 31,67). Раньше без описания страница была на 12 выше эталона;
  - истории: шапка MARELLA без описания — 97,9 % / 99,9 %, карточка действий — 98,3 % / 98,6 %, экран 9462 целиком — 98,3 % / 99,5 % (фикстуры `supplier-avatar-9462`, `product-supplier-9462-1…2`). 9463 — «Избранное» → «Поставщики», вёрстка 9322, отдельной истории нет.
- [x] 6.8 Контакты поставщика списком, у всех типов облачко (9468–9469):
  - вёрстка этапа 3.4 совпала с кадром: строки через 10, у всех типов облачко `message-circle`, подпись — тип («telegram», «max»), длинный адрес обрезается «…». История шторки с двумя контактами [9468] — 98,8 % / 99,2 %; `[ждём скрин]` сняты (PLAN §2.2, TEXTS.md «Тип контакта»). 9469 — системный диалог Telegram, не наш UI.
- [x] 6.9 Старая цена — только в «Акциях» (§19 п. 32): бейдж скидки и зачёркнутая цена — у карточек списка «Акции» (`useProductCards(tab, { discounts })`); в категориях, поиске, избранном, «Горячих», у поставщика и на странице товара — только текущая цена. У PriceCard и ProductScreen старой цены больше нет.
- [x] 6.10 Main Mini App (9457): инструкция и ранбук готовы — `/mybots` → бот → Bot Settings → Configure Mini App → Enable Mini App, URL `https://app.staging.seller-watcher.ru/`. Этап принят заказчиком; ручную настройку и проверку Main Mini App перед пилотом перенесли в 9.8 (самостоятельно BotFather не проверяли). Ранбук `infra/deploy/README.md`, «Бот в BotFather».
- [x] 6.11 Тематические иконки всех текущих категорий и подкатегорий вместо пустых картинок (решение заказчика 01.10.2026, PLAN §19 п. 58). SVG в `apps/miniapp/public/catalog-icons/`, используются на главной, в каталоге и в строках подкатегорий. Реальные картинки из админки имеют приоритет. CI run 36880990156 и деплой staging прошли; дополнения приняты заказчиком.
- [x] 6.12 Аватары поставщиков из Telegram (решение заказчика 01.10.2026, PLAN §19 п. 59). Найдены по каналам/контактам книги и загружены через CatalogWriter и `images.process`; на staging 87/87 поставщиков Садовода с готовыми фото, ожидающих загрузок 0. Повторный запуск пропускает существующие фото. Временные файлы импорта на сервере удалены; исходники и манифест — в игнорируемом `sadovod/avatars/`.
  - проверка дополнений 01.10.2026: lint, typecheck API и Mini App, обе сборки, size — прошли; 416 тестов Mini App, 4 теста загрузчика и 45 E2E — зелёные. Все 62 SVG и 87 фото декодируются; картинки проверены визуально. Lighthouse (5 прогонов): cold LCP 1803 мс, warm LCP 1423 мс, CLS 0; бюджеты не менялись.

- [x] 6.13 Оплата только картой (решение заказчика 01.10.2026, PLAN §19 п. 60): кнопки и клиент Stars убраны из бота, Mini App и лендинга; админка не даёт включить Stars или менять цену XTR; ЮKassa при первой оплате явно запрашивает `bank_card`; старый endpoint счёта всегда `unavailable`, pre_checkout всегда отказ. Миграция `20261001110000_card_only` выключает старый флаг и добавляет редакцию четырёх документов `2026-10-01.card-only`, сохраняя историю и согласия. Обработка уже совершённых платежей/возвратов остаётся для совместимости.
  - проверка: 2025 тестов пакетов и приложений, 45 E2E, lint, общий typecheck, все сборки и codegen:check — прошли. Тест новой редакции лендинга использует `now()` БД, чтобы рассинхрон часов Docker и macOS не влиял на выбор действующего документа. Size: старт 144,50 КБ gz, CSS 14,23 КБ gz. Lighthouse (5 прогонов): cold LCP 1812 мс, warm LCP 1428 мс, CLS 0.
  - staging: `stars_enabled=false` выставлен сразу, изменение записано в `audit_log`; оба флага ЮKassa остались включены. Платежей и подписок на staging до изменения не было. Полное обновление кода и редакции документов выполняется штатным CI/deploy после пуша в `main`.

**Этап 6 закрыт 01.10.2026 по решению заказчика.** Задачи 6.1–6.13 выполнены с переносом ручной настройки Main Mini App в 9.8. Дополнения с иконками и аватарами проверены и приняты заказчиком; CI run 36880990156 и деплой staging успешны. Новая фича — поиск похожих товаров по ссылке маркетплейса, отдельный этап 7 (PLAN §6.5, §17.1). Запуск пилота (этап 9), договор ЮKassa и прод-сервер остаются открытыми.

### Этап 7. Базовый поиск принят 02.10.2026; дополнения 7.9–7.11 (PLAN §6.5, §17.1)
Решение заказчика 01.10.2026: пользователь вставляет ссылку на внешний товар, получает похожие наши товары. Реализация начата в `stage-7` от `cae3ead`. Принятый объём — **только Wildberries**: Ozon и Яндекс Маркет отключены в API и worker, настройки сохранены в `infra/deploy/staging.env`. Обычный поиск и paywall сохранены. PR #1–#3 влиты в `main`; последняя ревизия `beb5a24`, [CI 36922626850](https://github.com/noobmaster-ru/tema/actions/runs/36922626850) и деплой staging успешны. **02.10.2026 заказчик проверил поиск, подтвердил достаточную скорость и разрешил закрыть этап.** Маленький каталог принят с отложенным расширением. Поддержка Ozon/Маркета, все диапазоны/форматы WB и количественные пороги качества не считаются подтверждёнными; отложенные проверки ниже остаются незавершёнными. Факты и ограничения — [docs/stage-7/README.md](docs/stage-7/README.md).
- [x] 7.0 План реализации, этапы и критерии приёмки внесены в PLAN.md; hardening/пилот выделен в следующий этап (до 03.10.2026 — этап 8, теперь этап 9).
- [x] 7.1 Исследовать три источника локально и с VPS в РФ; записать результаты, форматы, ошибки и ограничения. Для принятой версии выбран доступный WB CDN; недоступные источники отключены по решению заказчика.
  - [x] HTTP/Node/CDN-пробы локально и на российском VPS: WB CDN 10/10, Ozon 0/10, Маркет Node 9/10 VPS и 0/10 локально; Chrome локально/через VPS получил блокировки.
  - [ ] Отложено за рамки принятой версии: действующие share/short-примеры, полный диапазон WB и стабильный способ Ozon/Маркета не подтверждены. Документация кандидатов API исследована, доступ не куплен.
- [x] 7.2 Реализовать общий resolver/HTTP-клиент и адаптеры `packages/marketplaces`: URL/редиректы, SSRF, извлечение целевого Product, название/характеристики, фикстуры и пределы ресурсов. На staging разрешён только WB.
  - [x] Код resolver/трёх независимых адаптеров, закреплённый DNS/socket IP, HTTPS/редиректы/лимиты, WB CDN и целевой JSON-LD, фикстуры/SSRF/таймауты.
  - [ ] Отложено: живая успешность Ozon и всех допустимых форматов; живые Ozon-фикстуры пока отсутствуют.
- [x] 7.3 Контракты/API, `marketplace.resolve`, кэш метаданных, сессии владельца, дедупликация, лимиты/очередь и конечные состояния.
- [x] 7.4 Начальный подбор в нашем каталоге: тип/синонимы/признаки, FTS/триграммы, ранжирование/порог, актуальные карточки, пагинация и paywall. Реализация принята заказчиком на текущем каталоге; подробная оценка качества отложена.
  - [x] Начальные правила типа/назначения/аудитории и категорий, до 500 GIN-кандидатов, ranking_version=2; текущие карточки/курсоры/видимость проверены.
  - [ ] Отложено: порог 6 предварительный; ошибки назначения и бедные метаданные требуют разметки и оценки (7.6).
- [x] 7.5 UI в существующем поиске: длинная вставка, загрузка, распознанный источник, наши карточки, пусто/ошибка/повтор, очистка/смена запроса, возврат; тексты занесены в TEXTS.md.
- [ ] 7.6 **Перенесено в новый этап 8 (8.1/8.7), решение 03.10.2026:** расширенная разметка аналогов/случаев без аналога, held-out, количественная оценка качества и сравнение мультимодального улучшения. Базовая приёмка этапа 7 от 02.10.2026 сохраняется; эти проверки ещё не выполнены.
  - [x] Исследовательский прогон на 6310 товарах: 19 извлечённых WB/Маркет + 10 синтетических отрицательных случаев.
  - [ ] Это не 30 действующих ссылок и не held-out; доли ≥90%/≥80% по источникам не подтверждены, сравнение семантики пока не выполнено.
- [x] 7.7 Unit, интеграция и E2E с фикстурами, SSRF/paywall/cache/worker failure, локальные замеры на 50 тыс. товаров и бюджеты size/Lighthouse; все CI-проверки. Сетевая нагрузка VPS относится к 8.1.
  - [x] Локально: 2097 общих тестов, 49 E2E; lint/typecheck/build/size/codegen:check. Последующие локальные точечные проверки описаны в отчёте. 50 тыс.: последовательный подбор p95 52,6 мс; параллельно с чтением/текстовым поиском — 60,4 мс, готовая страница 9,4 мс (Fastify inject, не сетевой k6).
  - [x] Lighthouse (медиана 5): FCP 719 мс, cold LCP 1804 мс, warm LCP 1435 мс, CLS 0; старт 146,00 КБ gz и CSS 14,23 КБ в прежних бюджетах.
  - [x] Удалённый CI: [PR run 36912920054](https://github.com/noobmaster-ru/tema/actions/runs/36912920054) и [main run 36912933759](https://github.com/noobmaster-ru/tema/actions/runs/36912933759) успешны; 2100 тестов, 49 E2E, lint/typecheck/codegen/build/size/sops и Lighthouse. CI Lighthouse: FCP 689 мс, cold LCP 1620 мс, warm LCP 1386 мс, CLS 0.
  - [x] Диагностика сбоя CI после PR #2: [main run 36918709065](https://github.com/noobmaster-ru/tema/actions/runs/36918709065), `741de6d`, — 48/49 E2E, остальные проверки успешны. По trace тест возврата пустого подбора нажимал «Каталог», пока экран «Избранное» ещё не появился: активный таб уходил к корню (§5.1). Тест ждёт видимый экран и скрытую выдачу, затем проверяет исходный URL с `source_search`, пустую выдачу и один POST. Локально прошли 10 последовательных повторов исправленного сценария, весь набор 49 E2E одним worker и typecheck Mini App; поведение приложения и таймауты не менялись.
  - [x] Исправление E2E принято через PR #3 (`d56c86e`): [PR CI 36921502482](https://github.com/noobmaster-ru/tema/actions/runs/36921502482) успешен, 2100 тестов и 49/49 E2E. После слияния в `main` (`beb5a24`) успешны все проверки, образы и [деплой 36922626850](https://github.com/noobmaster-ru/tema/actions/runs/36922626850).
  - [ ] Не проверено: k6/нагрузка VPS/влияние на бота — продолжить в 8.1; субъективная оценка скорости заказчиком не заменяет эти измерения.
- [x] 7.8 Включение WB на staging и приёмка заказчиком; отключение адаптеров и ранбук. Приёмка трёх источников исключена из объёма закрытия решением заказчика.
  - [x] Код `f187e1d` выкачен штатным CI: API/worker/bot/Caddy healthy, `/api/health` 200 (Postgres/Valkey ok). Bootstrap без авторизации — 401. Это проверка развёртывания, не живая приёмка поиска.
  - [x] По решению заказчика 01.10.2026 включён только Wildberries: `MARKETPLACE_SEARCH_ENABLED=true`, `MARKETPLACE_SEARCH_SOURCES=wildberries`. Ozon и Яндекс Маркет отключены в API и worker; новые запросы к ним не создают задачи, worker не запускает их загрузку. При применении конфигурации штатным compose пересозданы worker, затем API по одной реплике; runtime-флаги проверены во всех трёх контейнерах, все healthy, `/api/health` 200. POST поиска по ссылке без авторизации — 401. Настройки сохранены на сервере и вошли в `main` через PR #2; штатные CI-деплои сохраняют режим только WB.
  - [x] 02.10.2026 заказчик подтвердил работу поиска на staging и достаточную скорость, разрешил закрыть этап. Небольшой каталог принят с отложенным расширением. Отдельная инструментальная проверка авторизованного bootstrap и полная матрица сценариев вручную агентом не подтверждены; не приравнивать приёмку к этим проверкам.
- **Закрыт 02.10.2026 по решению заказчика:** принята текущая версия поиска по WB после успешного CI/деплоя. Исходные критерии трёх источников и количественной оценки изменены решением заказчика (PLAN §6.5.8, §18 п. 12); ограничения и отложенные проверки сохранены выше.

**Новые дополнения после базовой приёмки (02.10.2026, PLAN §1 решение 13):** артикул выкачен на staging; заказчик разрешил начать реализацию подбора корзины и коммитить каждый завершённый шаг. Новая ветка — `stage-7-basket` от `28a669c`, дерево этой ревизии совпадает с принятым `main` `486b47a`. Базовая приёмка не подтверждает эти дополнения; [отчёт](docs/stage-7/extensions.md).

- [ ] 7.9 Поиск по одному артикулу Wildberries в существующем поле; реализация и отдельная приёмка CI/staging.
  - [x] ASCII-цифры → канонический WB URL в серверном resolver; положительный ID до 24 цифр, без округления, пробелы/ведущие нули нормализуются, ноль/превышение длины отвергаются. Артикул и ссылка используют один ключ/очередь/кэш, прежние флаги/авторизацию/лимиты.
  - [x] Mini App: paste запускает сразу, ручной ввод — Enter/«Найти похожие»; число не попадает в обычный GET поиска/`q`. Текстовый поиск, очистка/поздний ответ/reload и режим избранного сохранены. Тексты ошибок обновлены в TEXTS.md.
  - [x] Живой пример `103366108`: HTTP CDN локально и с VPS — 200, название джемпера и 13 характеристик; текущий Node resolver локально тоже успешен. Это не проверка остатков или количественная оценка качества.
  - [x] Локально: 65 тестов marketplaces, 76 API/paywall, 415 Mini App и 51/51 E2E одним worker; lint, общий typecheck, сборка Mini App и size-limit прошли. Старт 146,02/150 КБ gz, CSS 14,23/15 КБ, шторки 32,74/35 КБ; бюджеты не менялись.
  - [x] Lighthouse (медиана 5): FCP 730 мс, cold LCP 1795 мс, warm LCP 1424 мс, CLS 0; прежние бюджеты пройдены.
  - [x] Артикул опубликован: PR #4 (`28a669c`) влит в `main` (`486b47a`); [CI PR 36981045010](https://github.com/noobmaster-ru/tema/actions/runs/36981045010) и [CI/deploy main 36982685174](https://github.com/noobmaster-ru/tema/actions/runs/36982685174) успешны, 2111 тестов и 51/51 E2E.
  - [ ] Отдельная приёмка артикула заказчиком на staging ещё не подтверждена.
- [x] 7.10 Отдельный подбор корзины WB по общей ссылке `/basket?shareId=…` (PLAN §6.5.10). Реализованы HTTP-источник, подбор, API/worker и UI; PR #5 влит в `main` (`d9a8b7c`), CI/deploy успешны. 02.10.2026 заказчик проверил корзину на staging и подтвердил: «работает как надо». Принята текущая версия; расширенная матрица и количественная оценка качества не подтверждены.
  - [x] Первичные пробы ссылки заказчика: HTTP 498/защита WB или таймаут. Тогда состав и endpoint не получены; последующие 7.10.1–2 ниже подтвердили анонимный HTTP-путь. Подробные пробы, ограничения и предлагаемый серверный/UI путь — [отчёт](docs/stage-7/extensions.md).
  - [x] 02.10.2026 заказчик подтвердил, что товары общей корзины видны в обычном браузере в инкогнито без входа. Для этого примера аккаунт не требуется; автоматизированный доступ и доступ с VPS этим не подтверждены. Кандидат — Playwright без аккаунта с исследованием сетевого JSON.
  - [ ] Расширить живую матрицу: способ получения состава и ID вариантов/количество подтверждены для одной корзины; действующие/пустые/истёкшие дополнительные примеры с VPS ещё не проверены. Не использовать cookies/логин пользователя и не считать CDN карточек resolver корзины.
  - [x] 7.10.1 Playwright-прототип без аккаунта: обычный Chrome через CDP получил состав 30 позиций; найден точный публичный endpoint. Он проверен напрямую локально и с VPS в РФ (200, 68/93 мс). CLI обезличивает отчёт; 92 теста marketplaces, typecheck и lint прошли. Браузер на VPS не запускался; выбираем HTTP-адаптер без браузера ([результаты](docs/stage-7/extensions.md)).
  - [x] 7.10.2 DTO и безопасный HTTP-адаптер: точный endpoint/без редиректов, закрепление IP/SSRF, 1 МиБ и прежние 3/8-секундные таймауты. Все строки/варианты/количества сохраняются; лимит 50 без скрытого обрезания, повреждённые числа отвергаются. 117 тестов, typecheck/lint; текущий Node-адаптер получил 30 позиций локально (797 мс) и в изолированном контейнере на VPS (180 мс). Браузер в worker не нужен.
  - [x] 7.10.3 Подбор по позициям: ошибки отдельных карточек не теряют остальные строки, количества/варианты сохраняются; выбор комбинации максимизирует покрытие, затем релевантность. Разные исходные варианты не получают автоматически одну карточку. Общий кэш и semaphore с одиночным поиском проверены на Valkey; 127 тестов marketplaces и 7 интеграционных тестов кэша, typecheck/lint прошли. Живая оценка качества всей корзины ещё не выполнена.
  - [x] 7.10.4 Отдельные API/worker: приватная сессия 15 минут, чужому 404/владельцу истёкшей 410; URL/состав не уходят в pg-boss/логи. Свои лимиты 1 активная/3 в минуту/20 ожидающих и deadline 120 с; глобальный lease одной корзины, прежний WB semaphore для состава и карточек. 10 интеграционных тестов корзины, 80 проверок кэша/paywall/логов, 23 config + 2 worker, сборки API/worker, общий typecheck/lint прошли. UI и живой полный бюджет — следующий шаг.
  - [x] 7.10.5 Ленивый UI в существующем поиске: прогресс, покрытие N/M, исходные количества/варианты, выбор аналогов, сумма RUB/KZT, явные ошибки и прежний paywall. В роутере только UUID, состав/ссылка не сохраняются в browser storage. Все 2197 тестов (последовательно как CI), полный прогон 57 E2E + новая проверка 50 строк, typecheck/сборка/size/lint/codegen прошли. Lighthouse: FCP 718 мс, cold/warm LCP 1803/1424 мс, CLS 0. Экран просмотрен на синтетической фикстуре; последующая приёмка заказчиком на staging — ниже.
  - [x] Публикация и приёмка 7.10: [PR #5](https://github.com/noobmaster-ru/tema/pull/5), [CI PR 36999640919](https://github.com/noobmaster-ru/tema/actions/runs/36999640919) и [CI/deploy main 37000390980](https://github.com/noobmaster-ru/tema/actions/runs/37000390980) успешны, 2197 тестов и 58 E2E. После деплоя оба API/worker на `d9a8b7c`, healthy, `BASKET_SEARCH_ENABLED=true`, источник только WB; внешний health 200, новый POST без сессии 401. Заказчик подтвердил работу в Mini App 02.10.2026. Матрица живых корзин, ручная оценка аналогов и нагрузка с обычным поиском/ботом остаются открытыми.
  - [x] Живой полный путь одной корзины: 30 строк, 28 карточек/характеристик; локально 5,38 с (каталог пуст, качество не оценено), в изолированном контейнере РФ 6,374 с на 6306 видимых товаров, один автоматически выбранный кандидат. Две позиции вне подтверждённой карты CDN. Состав/данные заказчика в Git не сохранены; CLI/отчёты обезличены. Результат не означает, что остальных аналогов нет: нужна ручная оценка и расширение покрытия.

- [x] 7.11 Локальная реализация меню WB в первой вкладке (PLAN §6.5.11).
  - [x] Две большие кнопки вместо категорий, отдельные ленивые инструкции и поля поиска товара/корзины; категории и все прежние виды поиска на главной сохранены.
  - [x] Локальные lint/typecheck/build, 417 тестов Mini App и 61 E2E; мобильные скриншоты проверены. Size-limit: стартовый JS 147,26 КБ gzip / 150 КБ, CSS 14,28 / 15 КБ; каждый новый маршрут 3,61 / 30 КБ.
  - [x] Lighthouse текущей сборки: FCP 723 мс / 1000, холодный LCP 1818 / 2500, повторный LCP 1429 / 1600, CLS 0 / 0,05. Профиль 4G + VPN, медиана 5 прогонов; бюджеты сохранены.
  - [x] Публикация staging: коммит `0885b71`, [PR #7](https://github.com/noobmaster-ru/tema/pull/7) влит, main `2ea56e4`, [CI/deploy](https://github.com/noobmaster-ru/tema/actions/runs/37062533636) зелёные. Ревизия/healthy контейнеров, health и HTTP новых маршрутов/чанков/текстов проверены; поиск товара и корзины WB включён.
  - [ ] Приёмка нового меню/инструкций заказчиком в Mini App.

### Правки перед этапом 8 (03.10.2026, PLAN §6.5.12/§19 п. 63)
- [x] Новый бренд «Корзина» в Mini App, боте, админке, лендинге и текущих текстах; миграция тарифа/FAQ/правок бота и новых редакций документов. Исторические редакции/согласия и инфраструктурные идентификаторы сохраняются.
- [x] Повторное нажатие активной вкладки возвращает её корень, очищает поиск/параметры/локальное состояние и скролл; переключение вкладок сохраняет прежнее поведение, настройки аккаунта не меняются.
- [x] Чёрный курсор и доступный крестик очистки поиска товара/артикула и корзины WB; отмена ожидания и защита от позднего ответа.
- [x] Локальные проверки: 2212 unit/integration, 71 E2E (68 + 3), typecheck/сборки/lint; size старт JS 147,54/150 КБ gzip, CSS 14,32/15; Lighthouse штатного профиля — FCP 723/1000, cold/warm LCP 1816/2500 и 1434/1600 мс, CLS 0/0,05. Скриншоты главной/длинных полей проверены.
- [x] Публикация/миграция на staging: `1d1f3a0`, [PR #8](https://github.com/noobmaster-ru/tema/pull/8) влит, main `82dfde1`, [CI/deploy](https://github.com/noobmaster-ru/tema/actions/runs/37110504545) зелёные. Ревизия/healthy/health, опубликованные файлы и flags WB проверены; новые редакции документов действуют, прежняя история сохранена; бот «Корзина тест», канал «Корзина тест канал».
- [ ] Приёмка четырёх правок заказчиком в Telegram; ручная проверка заголовка/загрузочного экрана Main Mini App и внешних графических ассетов.

### Пополнение каталога Садовода (отдельная задача, 02.10.2026)
- [x] Найдены 50 новых поставщиков с опубликованными контактами разных соцсетей; повторные контакты, алиасы прежних магазинов и неподходящие источники исключены.
- [x] В существующий Excel добавлены 1 772 товара, все 10 127 доступных веб-фото альбомов и 50 аватаров; прежние ячейки сохранены, файлы и новые строки проверены. Ограничения качества — [отчёт сбора](.claude/memory/sadovod-collection.md).
- [x] По отдельному поручению заказчика все 10 127 новых фото товаров и 50 аватаров сохранены прямо в `tema-staging-images/images/`, без новых папок: 9 975 уникальных обработанных изображений, 1 013 456 545 байт. Применён существующий pipeline локально; ключи — SHA-256. Все объекты проверены HEAD/размером/MD5 и независимым списком S3, 70 скачанных образцов — SHA-256; ошибок 0. Исходники и Excel сохранены, БД не менялась. Манифест — игнорируемый `sadovod/collection_2026-10-02/s3-manifest.json`.
- [x] Новая партия импортирована/опубликована на staging по отдельному поручению: 45 магазинов, 1 667 товаров, 9 466 связей фото, 45 аватаров; пять неоднозначных магазинов отложены.
- [ ] Приёмка новой партии заказчиком в Mini App; наличие/действующие цены старых публикаций не подтверждены.

### Этап 8. Качество поиска товаров и корзин WB (PLAN §6.6, §17.2)
**Запланирован 03.10.2026. Реализация не начата.** Решение и исходные модели зафиксированы в плане/памяти; доступ к API/pgvector, качество, задержки и стоимость ещё не проверены. Базовая связка: PostgreSQL + pgvector; Qwen3-VL-Embedding-2B (1024 измерения), Qwen3-Reranker-0.6B, Qwen3.6-35B-A3B для подготовки карточек через API внутренних моделей Cloud.ru. Мультимодальный реранкер 2B — кандидат для сравнительного эксперимента. Генерация ответа LLM для выдачи товаров не требуется.

- [ ] 8.1 Разметить 100–200 товаров WB, случаи без аналога и корзины; разделить validation/held-out, зафиксировать baseline и цели качества.
- [ ] 8.2 Проверить API моделей, размерность, регион/лимиты/ошибки/расходы и pgvector в наших кластерах; секреты вне Git.
- [ ] 8.3 Подтвердить получение фото WB и подготовить очищенные/структурированные карточки с происхождением признаков; неизвестные характеристики сохранять неизвестными.
- [ ] 8.4 Хранилище/индекс и фоновая индексация: текст + 1–3 фото, версии модели/данных/обработки, отпечатки, идемпотентность и повтор после сбоя.
- [ ] 8.5 Гибридный подбор товара: визуальные/семантические/FTS-кандидаты, примерно 100 уникальных товаров, реранкер и порог, до 20 подходящих результатов; текстовый поиск/paywall/fallback сохранены.
- [ ] 8.6 Корзина: до 20 кандидатов на позицию, общий кэш/дедупликация артикулов, согласованный выбор, количество и частичные ошибки, до 50 строк, deadline 120 с.
- [ ] 8.7 Подтвердить качество на held-out, покрытие/ложные аналоги, p95/стоимость; сравнить реранкеры, пройти регрессии/CI и прежние size/Lighthouse/дедлайн товара 20 с.
- [ ] 8.8 Выкатка/проверка на staging, версия кэша/флаг/откат, живые примеры и приёмка улучшения заказчиком; обновить отчёт/чек-лист/TEXTS по факту.

**Готово, когда:** согласованные цели качества/стоимости/скорости подтверждены измерениями на отдельной выборке, регрессии и правила доступа сохранены, заказчик принял подбор товара и корзины на staging. Фиксация архитектуры и зелёный CI этого не подтверждают.

### Этап 9. Hardening и запуск пилота (PLAN §13–15, §17.3, §18)
**Это прежний этап 8, перенумерованный 03.10.2026. Отложен заказчиком 02.10.2026; возобновление не поручено.** Сбор Садовода и публикация 45 магазинов/1 667 товаров уже выполнены отдельно, приёмка новой партии открыта. Новый этап 8 улучшения поиска предшествует подготовке пилота.

После возобновления начать с **9.1 — сетевых нагрузочных сценариев k6**, затем 9.2 (безопасность) и 9.3 (алерты/учебное восстановление). Проверки на staging и итоговая проверка созданного prod-окружения сохраняются. До пилота остаются незавершённые живые сценарии оплаты/чеков и канала этапа 5, устройства и Main Mini App; первый prod app-выпуск и HTTPS подтверждены, приёмка владельцем открыта. Перенумерация не закрывает остальные проверки. Managed stage/prod подключены и проверены отдельно 03.10.2026 (блок инфраструктуры выше).

- [ ] 9.1 k6: все сценарии §14, включая картинки на холодном кэше.
- [ ] 9.2 Security review. CSP с `frame-ancestors https://web.telegram.org`, `trustProxy`, лимиты.
- [ ] 9.3 Алерты §13.4. Учебное восстановление PITR.
- [ ] 9.4 Шифрование: LUKS с удалённой разблокировкой, шифрование бэкапов.
- [ ] 9.5 Юридическое:
  - уведомления РКН (обработка ПД и трансграничная передача);
  - параметры чеков: `vat_code` = 8 (ИП на УСН с НДС 7 %) — `YOOKASSA_VAT_CODE` в `infra/deploy/<env>.env` с 29.09.2026; `payment_mode` [уточнить];
  - модерация ЮKassa и включение автоплатежей менеджером.
- [ ] 9.6 Прод-бот, бренд-ассеты заказчика, запуск пилота. Перед пилотом заменить временный контакт поддержки `@noobmaster_rus` на менеджера заказчика, когда он будет предоставлен.
- [ ] 9.7 Матрица устройств §18.2 целиком: Android LOW, Telegram Desktop (macOS и Windows), Telegram Web A и K, пользователь без VPN (перенесено с этапа 3, 29.09.2026).
- [ ] 9.8 Main Mini App перед пилотом: ручная настройка BotFather и проверка кнопки в профиле / `?startapp` для staging и прод-бота. Настройка прод-бота — после создания сервера и домена. Перенесено из 6.10 решением заказчика о закрытии этапа 6; фактическую настройку здесь не подтверждали.

## Открытые вопросы
Смотри PLAN §19 (значения по умолчанию уже заданы) и конфликты ⚠️ в TEXTS.md. Работу они не блокируют. Если задача упирается в один из них — спроси пользователя.
