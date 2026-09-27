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
- **Настройки** (только admin): флаги оплаты (§8.2), `duplicate_policy`, наценка на курс KZT, лимиты, задержка FAQ бота, тариф (`price_rub`, `price_xtr`, `trial_days`, период). Выключить действующий тариф из админки нельзя: без него не работает шторка оплаты.
- **Пользователи** (только admin): поиск по Telegram id или username, статус доступа. Платежи и согласия появятся на этапе 5 — сейчас на их месте пустые блоки.
- **Журнал действий** (только admin): `audit_log`, только чтение.

**Роли** [уточнить]: moderator — каталог и FAQ, admin — всё. В интерфейсе роли только прячут разделы; права проверяет admin API (403).

**Тексты и баннеры бота, FAQ бота** (§11 «Контент») — этап 4 (`bot_texts`, `bot_assets`). Их маршрутов в admin API пока нет.

## Вход и сессия

Email + пароль + TOTP (6 цифр). Сессию ставит admin API: httpOnly-cookie `tema_admin` (`Secure; SameSite=Strict; Path=/api/admin`). Скрипт страницы токена не видит, состояние входа узнаёт запросом `GET /auth/me` (`src/api/auth-provider.ts`). Поэтому админка и её API — один origin `admin.<domain>`; на `app.<domain>` путь `/api/admin/*` закрыт (404).

[уточнить] Как заводить админов: CRUD `admin_users` в контрактах нет, скрипта создания пока тоже нет.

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
