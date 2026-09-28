# CLAUDE.md — проект «tema»: Telegram-бот + Mini App, аналог «БАЗА»

Платная подписка открывает доступ к каталогу поставщиков: 400–500 поставщиков, 10 000+ товаров. Покупатель находит товар в Mini App и пишет поставщику напрямую в Telegram. Сейчас идёт **пилот**: юрлицо есть, реквизиты будут позже, ЮKassa работает в тестовом магазине.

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
- **Бренд-ассеты** (название, лого, баннеры) заказчик пришлёт позже. До этого — `{BRAND}` и заглушки.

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
| Всё сразу | `pnpm check` |
| Админка (dev) | `pnpm --filter @tema/admin dev` → https://admin.localhost:8443 (нужны `pnpm infra:up` и `pnpm --filter @tema/api dev`) |
| Создать администратора | `pnpm --filter @tema/api admin:create -- --email <email> --role admin\|moderator [--generate-password] [--reset]`; на сервере — только в работающем api-1: `deploy.sh compose exec api-1 node dist/admin-create.js …` (не `compose run`: его вывод уходит в лог контейнера и Loki; ранбук — `infra/deploy/README.md`, «Админка») |
| Сиды каталога (плитки, категории, FAQ, тариф, настройки) | dev — `pnpm db:seed`; сервер, разово — `deploy.sh compose run --rm --no-deps migrate node dist/seed.js` |
| Контрактный тест paywall (§18.8) | `pnpm --filter @tema/api exec vitest run test/paywall.test.ts` |
| Токены → `theme.css` (§12) | `pnpm --filter @tema/ui-tokens gen` (проверка без записи — `node packages/ui-tokens/scripts/generate-css.ts --check`); как устроено — `packages/ui-tokens/README.md` |
| Стенд компонентов (Storybook) | `pnpm --filter @tema/ui storybook` → http://127.0.0.1:6006; сборка — `pnpm --filter @tema/ui build-storybook`. Контракт компонентов и историй — `packages/ui/README.md` |
| Эталоны и фикстуры для сверки (§18.3) | `pnpm --filter @tema/ui refs [-- <id> …] [--force] [--verify]` (P3 → sRGB, обрезка y < 376, в `packages/ui/visual/refs`), `pnpm --filter @tema/ui fixtures [-- <name> …]` |
| Замеры по скриншотам | `pnpm --filter @tema/ui measure -- <refId\|кадр.png> color\|row\|col\|bbox\|match\|gradient\|crop …` (координаты — CSS px от верха webview) |
| Визуальная сверка историй | `pnpm --filter @tema/ui visual:compare -- <storyId…>\|--all\|--list` (результаты — `packages/ui/visual/.output/<storyId>/review.png`); в Playwright — `pnpm --filter @tema/ui test:visual`. Критерий: p95 ≤ 2 CSS px и ≥ 95 % границ в допуске в обе стороны (пара — граница того же направления и полярности); цвет — `color` в `result.json` |
| E2E Mini App (Playwright) | `pnpm --filter @tema/miniapp test:e2e`: dev-сервер Vite с моком Telegram и подменённым API (`apps/miniapp/e2e/mock-api.ts`), установленный Chrome, кадр 390×719 @3x |
| Ретранслятор: локальный тест / проверка с VPS в РФ | `pnpm relay:test` / `infra/relay/check.sh` (ранбук — `infra/relay/README.md`) |
| Секреты | `pnpm secrets edit\|encrypt\|decrypt\|rotate\|check <staging\|prod>` (порядок — `infra/secrets/README.md`) |
| Образы | `docker build -f infra/docker/Dockerfile --target <api\|bot\|worker\|caddy> .` |
| Деплой / откат | staging — автоматически из CI на push в `main`; prod — GitHub Actions → Deploy (workflow_dispatch). На сервере: `deploy.sh deploy\|rollback\|status\|infra` (ранбук — `infra/deploy/README.md`) |
| Бэкапы | `infra/backup/selftest.sh` (локально), `sudo infra/backup/install.sh` (на хосте), восстановление — `infra/backup/RESTORE.md` |
| Мониторинг | проверка конфигов — `infra/monitoring/check.sh`; на сервере — `deploy.sh monitoring up -d\|ps\|logs` (ранбук — `infra/monitoring/README.md`) |

---

## Этапы и чек-листы
Текущий этап: **3**. Порядок: 0 → 1 → 2 → 3, дальше 4 и 5 (они частично параллельны 3) → 6 → 7.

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
- **Готово, когда:** модератор заводит поставщика и товар с фото, API отдаёт их в пресетах, тест paywall зелёный.

### Этап 2. Дизайн-система (PLAN §12)
- [x] 2.1 `packages/ui-tokens`: все токены §12.1–12.6, включая вторую партию и режим без доступа → CSS-переменные и Tailwind `@theme`.
- [x] 2.2 `packages/ui`: компоненты §12.7 со всеми состояниями.
- [x] 2.3 Стенд Storybook + Playwright visual diff по методике §18.3: sRGB, обрезка y < 376, маска индикатора Home, прокрученные состояния.
- **Готово, когда:** оверлей со скриншотами расходится не больше чем на 1–2 px.

### Этап 3. Mini App (PLAN §2.2, §5)
Каждый экран делается в два шага. Сначала шаблон в `packages/ui/src/screens/<группа>` с экранной историей и сверкой всего кадра (README `packages/ui`, раздел «Экраны»). Потом маршрут в `apps/miniapp` с данными, тесты (`apps/miniapp/test`) и E2E (`apps/miniapp/e2e`). Экран читает параметры и search только через `useScreen` (`apps/miniapp/src/shell/screen-context.tsx`), а не хуками роутера: табы живут в `<Activity>`, и в скрытом табе хуки роутера вернули бы параметры активного.

Экранные истории — все сходятся (`visual:compare -- --all`, 0 FAIL):
- главная 9294, 9326, 9325, 9319; каталог 9297, 9328; категория 9298, 9299; список 9300, «Акции» 9318, шторка сортировки 9320; товар 9301, 9302, шторка контактов 9303; поставщики 9314, 9316, шторка категорий 9315, страница поставщика 9317; избранное 9295, 9321, 9322;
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
- [ ] 3.6 Избранное: товары и поставщики, поиск, сортировка; бейдж = товары + поставщики.
- [ ] 3.7 Профиль (валюта RUB/KZT, курс), FAQ-аккордеон.
- [x] 3.8 Ответ 402 открывает шторку оплаты (до этапа 5 — заглушка): одна шторка в каркасе (`shell/Paywall.tsx`) по `?sheet=payment` с любого экрана. Тариф, цены и способы — из bootstrap, кнопки способов пока без действия [этап 5.5].
- [ ] 3.9 Производительность (§5.3): size-limit ≤ 140 КБ gz на старте, Lighthouse CI (+100 мс RTT), RUM. Сейчас после 3.5 (gzip по отчёту Vite):
  - `index` — 131,5 КБ (после 3.3 — 129,4, после 3.4 — 130,9; 3.5 добавил 0,6: тексты, `openPaywall`, `?categories=`). Вместе с чанками главной, которые `index` и маршрут `/home` импортируют статически, — ≈144 КБ. Бюджет 140 пока не выполнен;
  - чанк списка — 1,4 КБ, шторки — 31,1 КБ отдельно; поставщики — 10,7 КБ (TanStack Virtual и Toast — в нём), страница поставщика — 2,0 КБ;
  - CSS — 14,94 КБ при бюджете 15: `@tema/ui/tailwind.css` сканирует все компоненты пакета.
- **Готово, когда:** E2E проходят по экранам 9294–9326 и 9328, кроме «Настроек»; экранные истории проходят сверку §18.3; бюджеты §5.3 выполнены; проверено на матрице устройств (§18.2).

### Этап 4. Бот и доступ (PLAN §7, §8.1)
- [ ] 4.1 BotFather: description, menu button (web_app, `?v=<build>`), команды `/start` и `/paysupport`, плейсхолдер загрузки.
- [ ] 4.2 `bot_texts` и `bot_assets` из TEXTS.md, кэш `file_id`, HTML-шаблоны.
- [ ] 4.3 Атомарный старт триала на `/start`, `access_until`, `access.recompute`, `notifications_sent`.
- [ ] 4.4 Сценарии B1–B4, callback-кнопки «Профиль» и «Тех поддержка», `my_chat_member`.
- [ ] 4.5 Закрытый канал: инвайт с `member_limit=1`, revoke после входа, кик через unban.
- [ ] 4.6 Общий лимитер отправки в Valkey, `outbox.dispatch`, `bot.faq` через 660 с.
- **Готово, когда:** выполнен пункт 9 из §18, триал и FAQ приходят, по окончании доступа — B4 и кик из канала.

### Этап 5. Платежи и «Настройки» (PLAN §8, §6.2)
- [ ] 5.1 Модель подписок и платежей (§9), стейт-машина, `applyPayment` по `metadata.payment_row_id`, конфликт провайдеров.
- [ ] 5.2 ЮKassa в тестовом магазине:
  - email и согласия (`checkout-data`, `consents`);
  - платёж и редиректор `/pay`, сообщение B5 с сырой ссылкой и кнопкой «🔁 Обновить ссылку»;
  - вебхуки (IP allowlist + GET), сверки, дубли, возвраты.
- [ ] 5.3 Автопродление: `charge_due`, повторы D+1/3/5, жёсткие и мягкие отказы, отказ от автосписаний по 376-ФЗ.
- [ ] 5.4 Stars (299 ⭐): `createInvoiceLink`, `pre_checkout` под advisory lock, `successful_payment`, апдейт `subscription`, возвраты, сверка. Staging-бот с ценой 1 ⭐.
- [ ] 5.5 Шторка оплаты в Mini App [решение 11].
- [ ] 5.6 Экран «Настройки» во всех состояниях (9305, 9327 и выведенные по §8.1), `/v1/billing`, «Отменить подписку» с учётом провайдера.
- [ ] 5.7 Лендинг на `<domain>`: тарифы, оферта, политика ПД, контакты. `legal_documents`.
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
  - реквизиты юрлица → параметры чеков (`vat_code`, `payment_mode`);
  - модерация ЮKassa и включение автоплатежей менеджером.
- [ ] 7.6 Прод-бот, бренд-ассеты заказчика, запуск пилота.

## Открытые вопросы
Смотри PLAN §19 (значения по умолчанию уже заданы) и конфликты ⚠️ в TEXTS.md. Работу они не блокируют. Если задача упирается в один из них — спроси пользователя.
