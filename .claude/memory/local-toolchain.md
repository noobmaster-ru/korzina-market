---
name: local-toolchain
description: На Mac пользователя нет pnpm в PATH и Node ниже engines; Docker выключен, 6379 занят локальным redis; полный pnpm test нестабилен — как запускать команды и тесты
metadata:
  node_type: memory
  type: reference
  originSessionId: 1c0e444e-07b8-45f8-bf73-f6a8e06409b0
  modified: 2026-09-30T08:11:33.254Z
---

На этой машине (28.09.2026) `pnpm` не установлен, `corepack pnpm` падает (corepack 0.33 не понимает нативный pnpm 12). Node — 24.3.0, а `engines` репозитория требует ≥ 24.11.0 (сборка и тесты при этом проходят).

Рабочий способ: `node ~/.cache/node/corepack/v1/pnpm/12.6.0/bin/pnpm.mjs <команда>` — pnpm 12.6.0 уже скачан туда. Удобно положить обёртку `pnpm` в scratchpad/bin и добавлять её в PATH.

Проверить перед использованием: может, пользователь уже поставил pnpm/Node 24 LTS.

**Dev-инфра для тестов API/db/worker (28.09.2026):** Docker Desktop обычно выключен — `docker desktop start`, дождаться `docker info`, потом поднять сервисы (ниже про valkey). Контейнер valkey при этом не стартует: порт 6379 занят локальным `redis-server` пользователя (Homebrew). Тестам это не мешает — `TEST_VALKEY_URL` = `redis://localhost:6379/1`, ключи с префиксом прогона, чистятся только свои. После тестов — `pnpm infra:down` (без `-v`) и `docker desktop stop`, чтобы вернуть как было.

**Docker Desktop: не `osascript quit`.** 28.09.2026 `quit` остановил только движок: `docker info` падал, а процессы Docker Desktop висели дальше, и `open -a Docker` потом не поднимал VM (в логе бэкенда «no route to host 192.168.65.7»). Работает CLI: `docker desktop status | start | stop | restart`.

**`pnpm infra:up` обрывается на valkey** (порт 6379 занят) и не доходит до остальных сервисов. Поднимать явно: `docker compose -f infra/compose.yaml up -d postgres imgproxy imgcache caddy`. Контейнер из оборванного `up` может ссылаться на удалённую сеть («network … not found») — `up -d --force-recreate <сервис>`, тома при этом целы.

**Полный `pnpm test` (turbo, все пакеты параллельно) на этой машине нестабилен:** в двух прогонах подряд падали разные тесты на таймаутах 5 с и таймерах (`main-start`, настройки в `@tema/db`, `@tema/telegram`, харнесс сверки в `@tema/ui`), а по пакетам всё зелёное. Падение в общем прогоне перепроверять запуском пакета отдельно.

**Стабильно — по одному пакету:** `pnpm turbo run test --concurrency=1 --force` — все 14 пакетов за ≈45 с (28.09.2026, два прогона). Turbo останавливается на первом упавшем пакете, и остальные не запускаются; чтобы увидеть все падения — `--continue`.

**Dev-серверы прошлых сессий остаются жить:** 28.09.2026 висели Storybook :6006 и Vite :5173 / preview :4173 из утренних сессий (осиротевшие, PPID 1; чьи — видно по `CLAUDE_CODE_SESSION_ID` в `ps eww`). `visual:compare` берёт уже запущенный Storybook (:6006), а Playwright E2E — свой Vite на :5174. В конце сессии гасить свои серверы вместе с Docker.

**Секреты staging/prod отсюда не расшифровать (28.09.2026):** нет `sops`, `age` и ключа age (с 29.09.2026 `sops` и `age` пользователь поставил — `/opt/homebrew/bin`; ключа age у сессии по-прежнему нет, его не искать) — по правилам проекта он в менеджере паролей пользователя; на сервер сессия сама не ходит — с 29.09.2026 у пользователя есть вход `ssh tema-staging` ([[staging-server-access]]), команды для сервера даём ему. Проверки с настоящими ключами — командой для пользователя через `sops exec-env` (образец — `scripts/s3-check.ts`), секреты в чат не просить.

**С 28.09.2026 в корневом `.env` настоящие креды** (S3-ключ приложения, BOT_TOKEN, BOT_TOKEN_PROD, токены Timeweb и registry; БД и Valkey — локальные). Значения не печатать: имена — `awk -F=`, хосты — через `new URL`. В `.env` раскомментирован `NODE_OPTIONS=--use-env-proxy`: Node 24.3 его не знает, и любой `node --env-file(-if-exists)=.env` падает («not allowed in NODE_OPTIONS») — это dev-скрипты api/bot/worker и `pnpm db:migrate`. Лечится Node ≥ 24.11 (engines) или комментарием. Для разовых запусков — передавать процессу только нужные переменные (так запускал `scripts/s3-check.ts`).

Для `migrate` и `codegen` из `@tema/db` при этом `.env` — обёртка в scratchpad, которая передаёт процессу только `DATABASE_URL` и `TEST_DATABASE_URL` из `.env` (без `NODE_OPTIONS`): `node <обёртка> scripts/migrate.ts` из `packages/db` (28.09.2026).

**Lighthouse и chrome-launcher (29.09.2026)** — в devDependencies **корня** (не приложения): установка для образов (`--filter @tema/miniapp...`) их не тянет, а `apps/miniapp/tooling/lighthouse.ts` находит их подъёмом по node_modules. Нужен установленный Google Chrome. Прогон — ≈ 45 с (калибровка + 3 холодных + прогрев + 3 повторных).

**Docker Desktop не достаёт до Docker Hub (29.09.2026):** `docker build` падает на `node:24-alpine` — «lookup production.cloudfront.docker.com: no such host … Docker Desktop has no HTTPS proxy». Локально есть только `caddy:2-alpine` и образы dev-инфры. Сборку образов проверяет CI; шаги `RUN` можно прогнать без Docker на копии файлов.

**Проект на Рабочем столе синхронизируется с iCloud Drive (29.09.2026, `defaults read com.apple.finder FXICloudDriveDesktop` = 1).** После `git stash push -u` / `stash pop` появились копии «имя 2.ext» (PLAN 2.md, App 2.tsx…) — конфликтные копии iCloud при быстрой перезаписи файлов. Они оказались побайтно равны текущим файлам (`cmp`), удалил. В `.git` копий не было. Массовые перезаписи рабочего дерева (stash, checkout веток, rebase) — только при необходимости; после них — `find . -name '* 2.*' -not -path '*/node_modules/*'`.

**Сессия 29.09.2026 (этап 4):** обёртка pnpm — файл `<scratchpad>/bin/pnpm` с `exec node "$HOME/.cache/node/corepack/v1/pnpm/12.6.0/bin/pnpm.mjs" "$@"`, в PATH перед командами (scratchpad у каждой сессии свой — создавать заново). Для тестов хватает контейнера postgres (`docker compose -f infra/compose.yaml up -d postgres`); Valkey для тестов — локальный redis :6379 db 1. В конце этапа 4 (29.09.2026) Docker остановлен: `docker compose -f infra/compose.yaml down` (без -v) и `docker desktop stop` — в следующей сессии поднимать заново (`docker desktop start`, дождаться `docker info`). Кодоген без .env: `cd packages/db && env $(grep -E '^(TEST_DATABASE_URL|DATABASE_URL)=' ../../.env | xargs) node scripts/codegen.ts [--verify]`.

**Сессия 29.09.2026 (этап 5):** правки файлов скриптами python3 (3.9.6): длинная строка с кириллицей в heredoc даёт `SyntaxError: Non-UTF-8 code` — писать скрипт в scratchpad файлом с первой строкой `# -*- coding: utf-8 -*-`. Dev-инфра для тестов — только `docker compose -f infra/compose.yaml up -d postgres` (Valkey — локальный redis :6379 db 1); env для vitest — `env $(grep -E '^(TEST_DATABASE_URL|DATABASE_URL|TEST_VALKEY_URL)=' .env | xargs) npx vitest run`.

**CI через gh (29–30.09.2026, gh авторизован):** `gh run list --limit 5`; ждать прогон — `gh run watch <id> --exit-status` в фоне (Bash `run_in_background`, придёт уведомление); упавшие шаги — `gh run view <id> [--attempt N] --log-failed`; перезапуск упавшего job (деплой staging пойдёт следом) — `gh run rerun <id> --failed`, только в рамках просьбы пользователя выкатить.

**Сессия 29.09.2026 (этап 5, третья):** всё как ниже; `docker desktop start` поднялся за секунды. `psql` в контейнере postgres — с `-U`/`-d` из `DATABASE_URL` (роли `postgres` нет: «role "postgres" does not exist»). Классификатор auto-mode временами не отвечает на Bash/WebFetch («no verdict») — повтор через минуту проходит, пока читать файлы через Read.

**Сессия 29.09.2026 (этап 5, вторая):** всё как выше — обёртка pnpm в scratchpad, `docker desktop start` → `docker compose -f infra/compose.yaml up -d postgres`, в конце `down` без -v и `docker desktop stop`. Dev-БД была отстающей на 5 миграций (billing… legal_documents_v1) — применил `env $(grep -E '^DATABASE_URL=' ../../.env | xargs) node scripts/migrate.ts` из packages/db. В локальном `.env` ключей ЮKassa НЕТ (пользователь говорил, что есть) — живая проверка оплаты только на staging. Caddyfile проверять: `docker run --rm -v "$PWD/infra/caddy:/c:ro" caddy:2-alpine caddy fmt /c/Caddyfile.prod | diff -q - …` и `caddy validate` для dev (прод не валидируется из-за модуля DNS Timeweb). Снимки страниц — временный E2E-spec в apps/miniapp/e2e с `page.goto('file://…')`, после — удалить.

**30.09.2026 (пятая сессия этапа 5):** ключа age staging на Mac больше нет (удалён по просьбе пользователя) — для `sops decrypt/edit` пользователь восстанавливает его из «Паролей» во временный файл. Поиск по `~/Desktop` и `~/Documents` (iCloud Drive) `find`/`grep` идёт минутами и может выкачивать файлы из облака — не сканировать их целиком. Обёртка pnpm в scratchpad, Docker для тестов (`docker desktop start` → `docker compose -f infra/compose.yaml up -d postgres`; Valkey — локальный redis :6379 db 1) — как раньше; в конце `down` без -v и `docker desktop stop`. Тесты пакета с БД: `pnpm --filter @tema/<api|worker> test` (читают `.env` сами через `testEnvFromFile`). Mac не спит во время долгих наблюдений — `caffeinate -i -t <сек>` в фоне (снять TaskStop).

**30.09.2026 (шестая сессия, этап 6):** обёртка pnpm в scratchpad, как раньше (`pnpm` 12 не знает `-s`). Python PIL сломан (x86_64 в venv) — картинки мерить через sharp: скрипты-помощники в `packages/ui/visual/.output/*.mjs` (оттуда резолвится sharp). В zsh переменная не бьётся на слова: `node x.ts ${=p}`; `echo =====` — ошибка (знак `=`). `timeout` на Mac нет. `pnpm test:e2e -- file.spec.ts` фильтр не передаёт — гоняет все E2E (43 шт., ≈30 с); отдельный файл — `pnpm exec playwright test e2e/<file>` из apps/miniapp. Docker Desktop и postgres в конце сессии оставлены запущенными (работа продолжается после /clear).

**01.10.2026 (седьмая сессия, этап 6):** всё как в шестой. Storybook :6006 запущен этой сессией фоном (`pnpm storybook` в packages/ui) — в конце работы погасить (`lsof -iTCP:6006 -sTCP:LISTEN`, kill). Правки CSS стенда (styles.css, theme.css) подхватывает HMR, но идущий `visual:compare -- --all` может поймать перезагрузку — не менять стендовые файлы во время полной сверки. Промежуточную версию файла для раздельных коммитов удобно собрать во временном worktree (`git worktree add --detach <scratchpad>/wt HEAD`, генератор/правки там, затем `git hash-object -w` + `git update-index --cacheinfo`), потом `git worktree remove --force`.

**01.10.2026 (восьмая сессия, этап 6):** фоновый субагент прошлой сессии пережил `/clear` и ещё 15 минут писал файлы — перед правкой «его» файлов смотреть `ListAgents` и ждать его отчёт. `pnpm build` идёт ≈1 с (Vite 8 + Rolldown), но две сборки подряд дали 77 конфликтных копий iCloud «имя 2.ext» в `apps/*/dist` (побайтно равны, удалены). Искать их только `find ./apps -path './apps/*/dist/*' -name '* 2.*'`: шаблон `* 2*` цепляет настоящие папки фото `sadovod/supply_photos/…` («Давил 25-49») — их не трогать.
