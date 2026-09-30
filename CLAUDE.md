# CLAUDE.md — проект «tema»: Telegram-бот + Mini App, аналог «БАЗА»

Платная подписка открывает доступ к каталогу поставщиков: 400–500 поставщиков, 10 000+ товаров. Покупатель находит товар в Mini App и пишет поставщику напрямую в Telegram. Сейчас идёт **пилот**: продавец — ИП (реквизиты — в документах и на лендинге), ЮKassa работает в тестовом магазине; боевой подключим к staging, когда выдадут ключ.

## Источники правды
| Файл | Что там |
|---|---|
| [PLAN.md](PLAN.md) | Полный технический план. Ссылки вида «§N» ведут туда. Перед задачей читай нужный раздел, а не весь файл |
| [TEXTS.md](TEXTS.md) | Тексты бота и Mini App, 1 в 1 с конкурентом, плюс список конфликтов ⚠️ |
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
- **Хостинг.** Все данные на VPS в РФ (152-ФЗ). Прод: 8 vCPU / 16 ГБ / 150+ ГБ NVMe. Текущая машина на 8 ГБ — под dev и staging. VPS в Нидерландах — **только** ретранслятор Bot API: Caddy без логов, бот работает через long polling с `apiRoot`.
- **Один origin** `app.<domain>`: `/`, `/api`, `/img`, `/pay`.
- **Оплата.** ЮKassa (ссылка в боте, как у конкурента; риск по ToS принят, есть флаги) и Telegram Stars по **299 ⭐**. Тариф: **месяц бесплатно без карты** (триал со старта `/start`), затем **499 ₽/мес** с автопродлением.
- **Без доступа каталог виден.** Скрыты контакты, список, страница и ассортимент поставщиков. Замок и размытие конкурента **не переносим**.
- **«Оформить подписку»** открывает шторку оплаты в Mini App.
- **Только Telegram, но с заделом под MAX:** `user_identities`, интерфейсы в `packages/platform`, фронтовый модуль `apps/miniapp/src/platform`.
- **Бренд** — «ТЕМА» (решение заказчика 29.09.2026). Лого, баннеры и иллюстрации заказчик пришлёт позже, до этого — заглушки.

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
| Импорт каталога из Excel (Садовод) | сервер: `deploy.sh compose run --rm --no-deps -v "$HOME/sadovod:/import:ro" api-1 node dist/catalog-import.js sadovod /import [--dry-run] [--limit N]`, после проверки — `… sadovod --publish` (ранбук — `infra/deploy/README.md`, «Импорт каталога»); dev, сухой прогон — `node src/catalog-import.ts sadovod ../../sadovod --dry-run` из `apps/api` с `DATABASE_URL` |
| Бюджеты размера Mini App (§5.3) | `pnpm size` (после `pnpm build`; конфиг — `apps/miniapp/.size-limit.ts`) |
| Lighthouse Mini App (§5.3) | `pnpm lighthouse` (после `pnpm build`; нужен Google Chrome; отчёты — `apps/miniapp/.lighthouse/`). Другой профиль — `LH_RTT_MS`, `LH_THROUGHPUT_KBPS`, `LH_CPU` |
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
| Деплой / откат | staging — автоматически из CI на push в `main`; prod — GitHub Actions → Deploy (workflow_dispatch). На сервере: `deploy.sh deploy\|rollback\|status\|infra` (ранбук — `infra/deploy/README.md`) |
| Бэкапы | `infra/backup/selftest.sh` (локально), `sudo infra/backup/install.sh` (на хосте), восстановление — `infra/backup/RESTORE.md` |
| Мониторинг | проверка конфигов — `infra/monitoring/check.sh`; на сервере — `deploy.sh monitoring up -d\|ps\|logs` (ранбук — `infra/monitoring/README.md`) |

---

## Этапы и чек-листы
Текущий этап: **5**. Порядок: 0 → 1 → 2 → 3, дальше 4 и 5 (они частично параллельны 3) → 6 → 7.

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
  - CI: lint → typecheck → test → build → образы в registry, доступный из РФ; деплой по SSH (§13.3);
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
  - staging, 30.09.2026: записаны 87 поставщиков (выключены), 24 подкатегории, 6 306 черновиков и 17 141 фото. Worker обрабатывает одно фото в 2 с, всего около 9,5 часа. Публикация — после выборочной проверки заказчиком. Имена папок из macOS в NFD команда находит сама (исправление 345e240; до его выкатки четыре папки переименованы на сервере вручную).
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
  - фильтр — `?categories=` (корневые категории из bootstrap, ИЛИ), шторка — `?sheet=filter`. Решение заказчика 28.09.2026: чипы меняют черновик, список фильтрует «Применить», «Сбросить» снимает выбор в шторке; закрыли без «Применить» — напоминание (Toast) с той же кнопкой. Вид выбранного чипа и текст карточки — [ждём скрин], тексты — наши заглушки (TEXTS.md);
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
  - FAQ (`/profile/faq`): `GET /v1/faq`, ответы — абзацы и списки, раскрыто сразу несколько. При открытии все пункты закрыты (решение заказчика 28.09.2026, §19 п. 49). Бренд в ответах — «ТЕМА» (с 29.09.2026; до того в сидах стояли плейсхолдеры `{BRAND…}`, их заменила миграция `20260929100000_brand_tema`);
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
- **Закрыт 29.09.2026:** E2E Mini App — 38 из 38 (CI, run 36533653750); сверка `visual:compare -- --all` — 323 истории, 0 FAIL; бюджеты §5.3 (size-limit) и Lighthouse — в CI; заказчик проверил приложение в боте на своём устройстве. Полная матрица §18.2 (Android LOW, Telegram Desktop, Web A и K) — перед пилотом, пункт 7.7.

### Этап 4. Бот и доступ (PLAN §7, §8.1)
- [x] 4.1 BotFather: description, menu button (web_app, `?v=<build>`), команды `/start` и `/paysupport`, плейсхолдер загрузки:
  - описание (с числом поставщиков `{SUPPLIERS}`), короткое описание, команды `/start`, `/paysupport`, `/terms` и кнопку меню «Приложение» → `MINIAPP_URL` выставляет worker — задача `bot.profile_sync` (`apps/worker/src/bot/profile.ts`). Запуски: при старте релиза, раз в сутки, после правки профиля на странице «Бот». Пишет только отличающиеся поля;
  - включается флагом `BOT_PROFILE_SYNC` (он есть только в `compose.prod.yaml`): локальный worker с токеном staging-бота профиль не трогает;
  - у worker один клиент Bot API на процесс (`src/telegram.ts`), им пользуется и `avatars.fetch`. Правило видимости каталога перенесено в `@tema/db`, чтобы числа в текстах бота совпадали с Mini App;
  - руками в BotFather — имя, аватар и экран загрузки, Main Mini App не включаем. Ранбук — `infra/deploy/README.md`, «Бот в BotFather».
- [x] 4.2 `bot_texts` и `bot_assets` из TEXTS.md, кэш `file_id`, HTML-шаблоны:
  - реестр текстов — `packages/telegram/src/bot-texts.ts`: ключ, формат (HTML Telegram или простой текст), лимит, плейсхолдеры, слот баннера, текст по умолчанию. В `bot_texts` — только правки админки, «Сбросить» их удаляет;
  - проверка HTML Telegram (`html.ts`): теги и атрибуты Bot API, вложенность, сущности, длина без разметки. Admin API проверяет текст до записи с самыми длинными значениями плейсхолдеров;
  - тексты по умолчанию — TEXTS.md с решениями 29.09.2026: бренд «ТЕМА», B4 — промо без скидки с «Подписка — {PRICE}», числа `{SUPPLIERS}` и `{PRODUCTS}` из каталога с округлением вниз, без конкурсов. B1, статус в триале и без доступа, инвайт, ответы поддержки, `/paysupport`, `/terms`, подписи команд — наши заглушки;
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
- **Закрыт 29.09.2026:** живая проверка на staging (деплой a45282c, CI run 36557229235) по §18 п. 9: двойной `/start` — один триал и одно B1; блокировка и разблокировка бота; B3 ровно один раз; по окончании доступа — одно B4 и удаление из канала. Канал (§18 п. 7): ссылка приходит после B1, после входа отзывается. «Оплата → снова вход» — на этапе 5. Прод-канал -1004495486640 («ТЕМА канал», частный): прод-бот — администратор с правами на ссылки и удаление участников (проверено через Bot API 29.09.2026).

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
- [x] 5.4 Stars (299 ⭐): `createInvoiceLink`, `pre_checkout` под advisory lock, `successful_payment`, апдейт `subscription`, возвраты, сверка (код и тесты; живая проверка на staging-боте с ценой 1 ⭐ — §18 п. 6):
  - счёт — `createStarsInvoiceLink` (`packages/telegram/src/stars.ts`, вход `@tema/telegram/bot-api`): подписка на 30 дней в XTR, payload `sub:<users.id>:<нонс>`; выписывают API (`POST /v1/billing/stars/invoice`, Bot API через ретранслятор по `TG_API_ROOTS`, лимит по `users.id`) и worker — url-кнопка под B4 и B8 (счёт не создался — шторка оплаты);
  - бот: `pre_checkout_query` сам, под advisory lock (свой счёт, флаг, цена, подписка с автопродлением, резерв на 10 минут; счёт известной подписки — всегда ok; сбой — отказ); `successful_payment`, `refunded_payment`, `subscription` — в `webhook_events` и `stars.process_event`;
  - worker (`src/billing/stars.ts`): оплата → `applyPayment` (продление по `invoice_payload`, повторное оформление старым счётом, конфликт — `stars.cancel` в той же транзакции), возврат → `applyRefund` (мимо нас — `external` и `stars.cancel`), `subscription` → флаг автопродления, при конфликте — сообщение `stars_conflict`; `stars.cancel` — `editUserStarSubscription`; `stars.reconcile` раз в сутки от `app_settings.stars_transactions_offset` (миграция `20260929180000_stars_reconcile`), старые резервы — `canceled`;
  - `billing.refund` — общий для ЮKassa и Stars (`src/jobs/billing.ts`): Stars — возврат, затем отмена продления; «Отменить подписку» для Stars — флаг и `stars.cancel` вместо 409;
  - тексты отказов pre_checkout, описание счёта и `stars.conflict` — наши заглушки (TEXTS.md).
- [x] 5.5 Шторка оплаты в Mini App [решение 11]:
  - шторка и оплата — отдельный чанк `apps/miniapp/src/shell/PaywallContent.tsx` (2,7 КБ gz; каркас держит только признак «открывали», экраны без доступа грузят её заранее — `preloadPaywall`), действия — `shell/paywall-actions.ts`; старт — 141,6 КБ gz;
  - карта: ссылка редиректора заранее, по тапу `openLink` синхронно из кэша запросов; нет данных для чека — форма email и согласий (`checkout-data`), затем ссылка; Stars — счёт и `invoice.openUrl` (`platform/payments.ts`), после `paid` — повторы bootstrap, пока не появится доступ;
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
  - `apps/api/src/landing`: `/` — сервис, тариф из `plans` (бесплатный месяц, ₽ и ⭐ по флагу), что даёт подписка, контакты и реквизиты, кнопка «Открыть в Telegram» (`getMe` кэшем, не ждёт Bot API); `/offer` — оферта и условия автоплатежей (`#autopay`), `/privacy` — политика и согласие (`#consent`), действующие редакции `legal_documents`. Без скриптов, стиль по хэшу в своём CSP, кэш 5 минут, staging — `noindex`;
  - документы — редакция `2026-09-29` (миграция `20260929190000_legal_documents_v1`): оферта (абонентский договор, акцепт оплатой, 499 ₽ / 299 ⭐, автопродление, отказ по ст. 16.1 ЗоЗПП, возврат за неиспользованные дни), условия автоплатежей (подключение, сумма и периодичность, повторы D+1/3/5, отключение), политика ПД (152-ФЗ, трансграничная передача Telegram) и согласие отдельным документом; реквизиты — «[●]». После неё форма шторки попросит согласие на новую редакцию;
  - редакция `2026-09-29.2` (миграция `20260929200000_legal_documents_v2`; данные и решения заказчика 29.09.2026): реквизиты ИП Козлова А. А. — ИНН, ОГРНИП, адрес без номера квартиры, email; хостинг-провайдер — ООО «ТАЙМВЭБ.КЛАУД» (Timeweb Cloud); видимые пометки в политике сняты, срок журналов — без числа. На лендинге — те же реквизиты (`REQUISITES`). Вычитка юриста — [уточнить у юриста] (PLAN §19 п. 54);
  - Caddy: сайт `<domain>` — `/`, `/offer`, `/privacy` в API, остальное — `apps/web/public` (`robots.txt`); dev — `https://localhost:8443`.
- **Готово, когда:** выполнены пункты 5–7 из §18.

### Этап 6. Экраны по новым референсам (PLAN §2.2 «[ждём скрин]»)
- [ ] Состояния «Настроек»: триал, после отмены, `past_due`, Stars.
- [ ] Выбранный фильтр поставщиков.
- [ ] «Новый Год».
- [ ] Продолжение главной и шеврон «Горячих».
- [ ] Контакты не из Telegram.

### Этап 7. Hardening и запуск пилота (PLAN §13–15, §18)
- [ ] 7.1 k6: все сценарии §14, включая картинки на холодном кэше.
- [ ] 7.2 Security review. CSP с `frame-ancestors https://web.telegram.org`, `trustProxy`, лимиты.
- [ ] 7.3 Алерты §13.4. Учебное восстановление PITR.
- [ ] 7.4 Шифрование: LUKS с удалённой разблокировкой, шифрование бэкапов.
- [ ] 7.5 Юридическое:
  - уведомления РКН (обработка ПД и трансграничная передача);
  - параметры чеков: `vat_code` = 8 (ИП на УСН с НДС 7 %) — `YOOKASSA_VAT_CODE` в `infra/deploy/<env>.env` с 29.09.2026; `payment_mode` [уточнить];
  - модерация ЮKassa и включение автоплатежей менеджером.
- [ ] 7.6 Прод-бот, бренд-ассеты заказчика, запуск пилота.
- [ ] 7.7 Матрица устройств §18.2 целиком: Android LOW, Telegram Desktop (macOS и Windows), Telegram Web A и K, пользователь без VPN (перенесено с этапа 3, 29.09.2026).

## Открытые вопросы
Смотри PLAN §19 (значения по умолчанию уже заданы) и конфликты ⚠️ в TEXTS.md. Работу они не блокируют. Если задача упирается в один из них — спроси пользователя.
