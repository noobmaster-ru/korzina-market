# apps/admin

Админка на `admin.<domain>` (PLAN §11, этап 1.6): SPA на Refine v5 + Ant Design 5 (локаль ru_RU), react-router 7, Uppy 6 (загрузка фото прямо в S3), dnd-kit (порядок перетаскиванием). Работает только с admin API `/api/admin/v1/*` (`apps/api`, контракты `@tema/contracts` → `admin/*`).

## Команды

| Что | Команда |
|---|---|
| dev | `pnpm infra:up`, `pnpm --filter @tema/api dev`, `pnpm --filter @tema/admin dev` → https://admin.localhost:8443 |
| сборка | `pnpm --filter @tema/admin build` → `dist/` (в прод-образ Caddy попадает как `/srv/admin`) |
| проверки | `pnpm --filter @tema/admin typecheck`, `pnpm --filter @tema/admin test` |

**Dev.** Vite слушает :5174, dev-Caddy (`infra/caddy/Caddyfile.dev`) отдаёт его на `https://admin.localhost:8443` вместе с `/api/admin/*` → API на :3000 и `/img/*` → imgcache. Админка открывается только так, а не на :5174 напрямую: cookie сессии — `Secure`, и она должна жить на том же origin, что и API. Настройки Vite — `ADMIN_DEV_HOST`, `ADMIN_DEV_ALLOWED_HOSTS` в корневом `.env`.

## Разделы (§11)

- **Товары:** статусы (черновик, опубликован, в архиве), Hot, цена и старая цена в ₽ (в API — копейки), фото через Uppy, порядок фото перетаскиванием (первое — обложка). Предупреждения CatalogWriter о контактах в тексте (`contact_warnings`) показываются на странице товара, в списке и после сохранения. Сохранение они не блокируют.
- **Поставщики:** имя с emoji, описание, аватар, корневые категории (мультивыбор), контакты разных типов (§19 п. 37), порядок — отдельная страница с перетаскиванием.
- **Категории:** дерево в 2 уровня, порядок перетаскиванием внутри уровня, миниатюры подкатегорий.
- **Плитки:** один набор на главную и каталог, порядок перетаскиванием, картинка.
- **FAQ приложения:** вопрос и ответ из абзацев и маркированных списков, превью, порядок перетаскиванием.
- **Настройки** (только admin): флаги оплаты (§8.2), `duplicate_policy`, наценка на курс KZT, лимиты, задержка FAQ бота, тариф — правятся только `price_rub`, `price_xtr`, `trial_days` (§11). Название, подпись периода и `period_days` показываются только для чтения, admin API их не принимает: у Stars период строго 30 дней, поэтому и у ЮKassa 30 (§8.1, §19 п. 5). Выключить действующий тариф из админки нельзя: без него не работает шторка оплаты.
- **Пользователи** (только admin): поиск по Telegram id или username, статус доступа. Платежи и согласия появятся на этапе 5 — сейчас на их месте пустые блоки.
- **Журнал действий** (только admin): `audit_log`, только чтение.

**Роли** [уточнить]: moderator — каталог и FAQ, admin — всё. В интерфейсе роли только прячут разделы; права проверяет admin API (403).

**Тексты и баннеры бота, FAQ бота** (§11 «Контент») — этап 4 (`bot_texts`, `bot_assets`). Их маршрутов в admin API пока нет.

## Вход и сессия

Email + пароль + TOTP (6 цифр). Сессию ставит admin API: httpOnly-cookie `tema_admin` (`Secure; SameSite=Strict; Path=/api/admin`). Скрипт страницы токена не видит, состояние входа узнаёт запросом `GET /auth/me` (`src/api/auth-provider.ts`). Поэтому админка и её API — один origin `admin.<domain>`; на `app.<domain>` путь `/api/admin/*` закрыт (404).

**Администраторы.** Раздела для них в админке нет (CRUD `admin_users` в контрактах нет): учётные записи заводит скрипт `apps/api/scripts/admin-create.ts`.

| Где | Команда |
|---|---|
| dev | `pnpm --filter @tema/api admin:create -- --email <email> --role admin\|moderator [--generate-password]` |
| сброс пароля и TOTP (потерян телефон) | то же с `--reset`: учётная запись включается, открытые сессии завершаются |
| сервер | `deploy.sh compose exec api-1 node dist/admin-create.js --email <email> --role admin\|moderator [--generate-password] [--reset]` |

- Пароль вводится скрытно дважды (или `--generate-password` — печатается один раз).
- Секрет TOTP печатается один раз как `otpauth://` URI — сразу добавьте его в приложение-аутентификатор (QR: `qrencode -t ansiutf8 '<URI>'`).
- На сервере — только `compose exec` в работающий `api-1`, не `compose run`: вывод `run` попадает в лог контейнера, а оттуда в Loki (§13.4), вместе с секретом TOTP и паролем.
- `ADMIN_TOTP_KEY` задайте до создания первого админа: с ним секрет TOTP хранится в БД зашифрованным (AES-256-GCM, `apps/api/src/admin/totp.ts`), без него — открытым. В dev ключ необязателен, на staging и проде обязателен: без него не стартует `compose.prod.yaml`, а `admin:create` с `NODE_ENV=production` завершается ошибкой. Если ключ сменить или убрать позже, вход отвечает 500 — нужен `--reset`.

## Прод: Caddy, CSP, S3

Сайт `admin.{$APP_DOMAIN}` в `infra/caddy/Caddyfile.prod`:

- статика из `/srv/admin`: `index.html` — `no-cache`, `/assets/*` — `immutable`, неизвестный путь — `index.html` (history-роутер);
- `/api/admin/*` → api, прочий `/api/*` → 404, `/img/*` → imgcache (превью фото);
- `X-Frame-Options: DENY`, `frame-ancestors 'none'`, `X-Robots-Tag: noindex`, `robots.txt` с `Disallow: /`;
- опционально IP allowlist: `ADMIN_IP_ALLOWLIST` — CIDR через пробел (иначе доступ отовсюду).

**CSP:** `default-src 'self'; script-src 'self'; style-src 'self' 'nonce-…'; connect-src 'self' {$S3_UPLOAD_ORIGIN}; …`

- **Nonce для стилей.** antd 5 вставляет `<style>` во время работы (CSS-in-JS), хешами их не описать, а `'unsafe-inline'` не используем. Caddy кладёт один и тот же случайный `{http.request.uuid}` в заголовок CSP и в `<meta name="csp-nonce">` (директива `templates`, шаблон в `index.html`). `src/csp.ts` передаёт nonce в antd и ставит его тем `<style>`, которые rc-компоненты создают сами.
- **Проверка в Chrome.** Все экраны под этим CSP проверены: нарушений нет.
- **`S3_UPLOAD_ORIGIN`** — origin бакета, куда Uppy грузит фото по presigned URL. Формат virtual-host, как в ответе `POST /api/admin/v1/uploads/sign`: `https://tema-staging-images.s3.twcstorage.ru`. Если переменная не задана, загрузка фото блокируется CSP.

**CORS бакета** (настраивается у провайдера S3 один раз):

```json
[{
  "AllowedOrigins": ["https://admin.<domain>"],
  "AllowedMethods": ["PUT", "POST", "GET", "DELETE"],
  "AllowedHeaders": ["*"],
  "ExposeHeaders": ["ETag"],
  "MaxAgeSeconds": 3600
}]
```

Методы нужны для multipart: создание (POST), части (PUT), завершение (POST), список частей (GET), отмена (DELETE). Без `ETag` в `ExposeHeaders` Uppy не соберёт multipart-загрузку: файлы больше 5 МБ.

**Lifecycle для `uploads/`** (исходники удаляются через 7 дней [уточнить], брошенные multipart — через 1 день; применено в обоих бакетах) — [infra/deploy/README.md](../../infra/deploy/README.md), раздел «Бакет фото `tema-<env>-images` (разово)».

**Location в ответе CompleteMultipartUpload.** `@uppy/aws-s3` 6 (S3mini) требует в ответе завершения multipart и `<Key>`, и `<Location>`, иначе помечает загрузку неудачной — уже после того, как все части легли в бакет. AWS, Ceph RGW и MinIO `Location` отдают. [уточнить] Для Timeweb это не проверено: на staging один раз загрузить через админку фото больше 5 МБ и записать результат сюда.
