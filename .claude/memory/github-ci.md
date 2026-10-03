> Обновление 03.10.2026: `dev` → stage автоматически при STAGE_DEPLOY_ENABLED=true,
> `main` → prod автоматически после успешных проверок и четырёх образов; ручной Deploy —
> повтор/откат. STAGE_DEPLOY_*/PROD_DEPLOY_* и два registry опубликованы в dev.
> Перенос managed stage и Deploy 37134320534 (`61ed865`) успешны, новый stage HTTPS проверен.
> Владелец слил PR #9 в main144425d; prod CI/Deploy37135907901 successful, бот и7app-сервисов
> healthy, trusted prod app/root/admin/offer/privacy200. [Текущая заметка](infra-managed-cicd.md)
> и [ранбук](../../../infra/deploy/MANAGED.md). Ниже — исторический срез 28.09.2026,
> прежняя схема main → stage и общие secrets больше не действуют в dev.

---
name: github-ci
description: "GitHub и CI (28.09.2026): приватный репозиторий на Free, настройки деплоя — уровня репозитория + DEPLOY_TARGET_ENV; staging деплоится CI из main; пуш в main делает пользователь; ловушки первого запуска"
metadata:
  node_type: memory
  type: project
  originSessionId: 8c8bb2fd-802d-468f-9d25-fb7965966514
  modified: 2026-09-28T20:35:15.425Z
---

Состояние на 28.09.2026 (github.com/noobmaster-ru/tema, `gh` залогинен как noobmaster-ru):
- **Репозиторий приватный** (до 28.09.2026 был публичным), тариф Free: нет защиты веток и окружений — API отвечает 403 «Upgrade to GitHub Pro». Пользователь: «Pro подключим потом». Тогда — окружения staging/prod со своими DEPLOY_* и правилом «только main», защита main (ранбук `infra/deploy/README.md`, «Настройки GitHub»).
- **Настройки Actions — уровня репозитория.**
  - vars: `REGISTRY` (`tema-registry.registry.twcstorage.ru/tema`), `DEPLOY_TARGET_ENV=staging`, `DEPLOY_SSH_HOST=5.42.107.126`, `DEPLOY_SSH_USER=deploy`, `DEPLOY_SSH_KNOWN_HOSTS` — строка целиком «<хост> ssh-ed25519 <ключ>», отпечаток SHA256:TIRSeIZd1iH1V1XQqiqhWCfl4lJ9zwneLDENnMmfuPQ;
  - secrets: `REGISTRY_USERNAME`, `REGISTRY_PASSWORD`, `DEPLOY_SSH_KEY`;
  - `deploy.yml` отказывает при выкатке не в `DEPLOY_TARGET_ENV`, поэтому prod из GitHub не выкатить до Pro.
- **CI на push в main** (ci.yml):
  - check: lint → typecheck → `pnpm test --concurrency=1` → codegen:check → build → проверки бандлов и секретов, ≈ 4–5 мин на раннере 2 vCPU;
  - с 29.09.2026 (этап 3.9; первый прогон — run 36533653750, зелёный, check 7 мин 52 с) после build: `pnpm size`, E2E Mini App (`pnpm --filter @tema/miniapp test:e2e`, Chrome раннера) и `pnpm lighthouse` (+≈ 2–3 мин); при падении — артефакт `miniapp-reports` (`.lighthouse/`, `test-results/`). Lighthouse калибрует CPU по индексу раннера и в CI идёт с `--no-sandbox` (AppArmor на Ubuntu 24.04);
  - затем образы api/bot/worker/caddy/postgres и деплой staging по SSH;
  - первый полный зелёный прогон с деплоем — 28.09.2026 (run 36468785247).
- **Ловушки первого запуска, все исправлены:**
  - setup-node v5 сам включал кэш pnpm по `packageManager` → `package-manager-cache: false`;
  - сравнение кадров @tema/ui на 2 vCPU не укладывалось в 5 с → timeout 30 с, пакеты по одному;
  - known_hosts без хоста и типа;
  - ключа CI не было в authorized_keys пользователя deploy → `Permission denied (publickey)`, код 255;
  - повторный `prepare-server.sh` перезаписывает authorized_keys deploy ключами root — CI-ключ потом добавить заново.
- **Как смотреть:** логи job — `gh api repos/noobmaster-ru/tema/actions/jobs/<id>/logs` (`gh run view --log` отдавал пусто). Версию на staging сверять по хешу `assets/index-*.js` на `https://app.staging.seller-watcher.ru/`.
- **Пуш в main из сессии без явной просьбы блокирует классификатор авто-режима** («Out-of-Place Publication», 28.09.2026), а сразу после отказа — даже чтение веток. По явной просьбе пользователя 29.09.2026 пуш прошёл ([[stage-branches]]).
- **Staging для теста:**
  - кнопку меню бот пока не ставит (этап 4.1) — у staging-бота она задана вручную в BotFather: `https://app.staging.seller-watcher.ru/`, «Приложение»;
  - триал сейчас выдаётся SQL-ом на сервере (бот начнёт на этапе 4.3);
  - сиды, админ и тестовый контент пользователь завёл 28.09.2026;
  - CSP пускает Telegram Web (`frame-ancestors https://web.telegram.org`).

**Why:** без этого следующая сессия снова полезет пушить и настраивать деплой вслепую.

**How to apply:** перед работой с CI — `gh run list`, `gh variable list`, `gh secret list`; пуши и настройки GitHub — за пользователем. Ветки — [[stage-branches]], ход этапа — [[stage-3-progress]].
