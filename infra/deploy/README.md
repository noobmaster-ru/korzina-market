# Прод и staging: сборка, деплой, откат

Реализует PLAN §13.1 (VPS в РФ) и §13.3 (CI/CD, секреты). Staging живёт на текущей машине 8 ГБ, прод — на отдельном VPS 8 vCPU / 16 ГБ (§19 п. 1). Структура у обоих одинаковая, различаются только env-файлы.

```
GitHub Actions (ci.yml)                       VPS в РФ (/opt/tema/<env>)
  lint / typecheck / test / build / E2E
  build → Lighthouse; все проверки → check
  образы api/bot/worker/caddy/postgres ──push──► registry в РФ ──pull──┐
  bundle.sh → releases/<sha>/ ──────ssh/tar──► releases/<sha>/deploy/deploy.sh deploy
                                                 архив WAL-G → миграции → api-1 → api-2 → остальное
```

| Файл | Что это |
|---|---|
| `infra/docker/Dockerfile` | образы `api`, `bot`, `worker` (Node 24 alpine, non-root, prod node_modules) и `caddy` (статика Mini App и лендинга, Caddyfile, CSP) |
| `infra/compose.prod.yaml` | сервисы прода и staging; наружу открыт только Caddy (80, 443/tcp+udp) |
| `infra/caddy/Caddyfile.prod` | `<domain>`, `app.<domain>` (SPA + `/api` `/img` `/pay`), `admin.<domain>` (SPA админки + `/api/admin/*`, CSP с nonce, опциональный IP allowlist — [«Админка»](#админка)), `:9180` (метрики, только внутри сети compose) |
| `infra/deploy/<env>.env` | несекретные настройки окружения: домен, registry, S3, лимиты ресурсов |
| `infra/secrets/<env>.env` | секреты, sops + age ([README](../secrets/README.md)) |
| `infra/deploy/bundle.sh` | собирает каталог релиза для сервера |
| `infra/deploy/deploy.sh` | деплой, откат, пересоздание БД, запуск мониторинга — выполняется на сервере |
| `.github/workflows/ci.yml`, `deploy.yml` | CI, публикация образов, деплой staging; ручной деплой прода и откат |

## Как устроен деплой

1. CI на push в `main`:
   - проверяет код;
   - собирает образы с тегом = полный SHA коммита;
   - образ postgres пересобирается только при изменении `infra/postgres`, его тег — хеш дерева каталога;
   - `bundle.sh` собирает релиз, CI заливает его в `/opt/tema/staging/releases/<sha>/`.
2. `deploy.sh deploy` на сервере:
   - расшифровывает секреты в tmpfs (ключ age есть только на сервере);
   - `docker compose pull`;
   - поднимает postgres и valkey, **не пересоздавая** их;
   - проверяет архив WAL-G: `tema-walg-check` в контейнере postgres пишет в хранилище и ждёт архивации нового сегмента (`infra/backup/README.md`). Общий срок — `WALG_CHECK_TIMEOUT` (60 с), при `PG_WAL_ARCHIVE=off` проверка сразу проходит. Если архив не пишется, деплой **останавливается до миграций**: работающий релиз не тронут, откатывать нечего, в логе — причина и что проверить. Без работающего архива миграции шли бы без точки PITR перед изменением схемы. Выкатить осознанно, например исправление во время сбоя S3: `WALG_CHECK=warn …/deploy.sh deploy`, тогда проверка только предупреждает;
   - запускает миграции `node dist/migrate.js` из нового образа api. Схема меняется по expand/contract, поэтому старый код работает на новой схеме;
   - перезапускает `api-1`, ждёт healthcheck `/api/health`, выжидает `API_SETTLE_S` (6 с — дольше `health_interval` Caddy, чтобы Caddy успел увидеть вернувшуюся реплику), затем `api-2`. Пока один процесс перезапускается, Caddy отправляет запросы во второй;
   - перезапускает imgproxy, imgcache, worker, bot и caddy и ждёт у всех `healthy`. У bot и worker нет HTTP: их healthcheck — свежесть файла `HEALTH_FILE`, который процесс обновляет раз в 15 с, пока работает (runner grammY / pg-boss, `infra/docker/Dockerfile`). Недоступность всех ретрансляторов Bot API (§13.2) бот **не** роняет: runner повторяет getUpdates, пульс идёт, контейнер healthy, и деплой во время блокировки ретранслятора проходит, а не откатывает весь релиз. Её видно по событиям пула корней в логе бота, алерт «недоступен ретранслятор» (§13.4) появится вместе с метриками бота (этап 9.3);
   - `SETTLE_S` (10 с) проверяет, что ни один сервис не перезапустился и не стал нездоровым сразу после выкатки: иначе бот, который упал на первом запросе (например, 401 на отозванный токен) и был поднят `restart: unless-stopped`, выглядел бы успешным деплоем;
   - переключает симлинки `current` и `previous`.
3. Если падает любой шаг после проверки архива WAL-G, выполняется автоматический откат на прежний `current`: без миграций, тем же порядком. Скрипт завершается с ошибкой, и CI красный. При непрошедшей проверке архива CI тоже красный, но отката нет: до неё работающие сервисы не меняются.

У Caddy для API только активная проверка здоровья (`Caddyfile.prod`, сниппет `api_upstream`). Пассивная (`fail_duration`, `max_fails`) держит ошибки соединения 30 с: реплика, перезапущенная первой, оставалась «мёртвой» для Caddy, когда деплой уже останавливал вторую, и запросы получали 503 — сотни за деплой (§13.3).

Проверено:
- на макете: две реплики API со стартом ~1 с за Caddy с конфигом `api_upstream`, 40 RPS, три поочерёдных перезапуска как в `deploy.sh` — 1454 запроса, все 200. С пассивной проверкой тот же сценарий давал сотни 503;
- на макете с образами-заглушками: при пересоздании Caddy обрывается одно соединение; автоматический откат при непрошедшем healthcheck; ручной откат;
- healthcheck bot/worker на заглушке: `compose up --wait` падает на процессе, который падает при старте, а процесс, упавший уже после `healthy`, ловит проверка `SETTLE_S`;
- ветвление `deploy.sh` на заглушках docker compose (Ubuntu 24.04, bash 5.2, GNU timeout): при непрошедшем `tema-walg-check` деплой останавливается до миграций без отката, `WALG_CHECK=warn` выкатывает дальше, зависшая проверка обрывается через `WALG_CHECK_TIMEOUT + 30` с, `infra` падает с ошибкой; отказ `monitoring up` при чужом мониторинге и защита его релиза от очистки.

Прод деплоится вручную: Actions → **Deploy** → Run workflow → `environment: prod`, `ref: <sha из main, уже проверенный на staging>`. Секреты окружения `prod` доступны только запуску из `main`, а подтверждение ревьюером — если его даёт тариф GitHub (см. «Настройки GitHub»).

**Откат** — тот же workflow с `action: rollback` или на сервере:
```sh
/opt/tema/<env>/current/deploy/deploy.sh rollback
```

## Подготовка сервера (один раз на окружение)

Шаги 1–5 ниже выполняет [`prepare-server.sh`](prepare-server.sh): `ssh root@<IP> 'bash -s <staging|prod>' < infra/deploy/prepare-server.sh`. Прод подготовлен так 26.09.2026.

1. **Docker Engine + compose plugin** (compose ≥ 2.24: `--wait`, `start_interval`), `sops` ≥ 3.9, `curl`, `flock` (util-linux), `timeout` (GNU coreutils).
2. **Пользователь `deploy`** в группе `docker`. SSH только по ключу; ключ CI — отдельный, на этого пользователя.
3. **Каталог:** `deploy.sh` пишет прямо в `/opt/tema/<env>` (блокировка, симлинки `current`/`previous`), поэтому владелец — `deploy` у обоих каталогов. `install -d -o` назначает владельца только перечисленным каталогам, промежуточные остаются за root:
   ```sh
   sudo install -d -o deploy -g deploy /opt/tema/<env> /opt/tema/<env>/releases
   ```
4. **Ключ age** — [infra/secrets/README.md](../secrets/README.md), шаг 1.
5. **Фаервол:** входящие только 22 (лучше с allowlist), 80/tcp, 443/tcp и 443/udp (HTTP/3). Docker публикует порты в обход ufw, поэтому наружу в compose открыт только Caddy, а postgres и valkey не публикуются вовсе.
6. **Реальный IP клиента.** Для IPv4 Docker сохраняет адрес источника. Если на хосте включён IPv6, в `/etc/docker/daemon.json` должно стоять `"userland-proxy": false` (или `ip6tables: true`). Иначе у клиентов по IPv6 в логах и лимитах будет адрес шлюза.
7. **Базовые образы.** valkey, nginx и imgproxy тянутся с Docker Hub и ghcr.io — из РФ это ненадёжно (§13.3). Варианты:
   - `"registry-mirrors": ["https://mirror.gcr.io"]` в `daemon.json` (только для Docker Hub);
   - указать `VALKEY_IMAGE`, `NGINX_IMAGE`, `IMGPROXY_IMAGE` на зеркало в `infra/deploy/<env>.env` [уточнить: какое зеркало доступно].
8. **DNS:** A/AAAA-записи `<domain>`, `app.<domain>`, `admin.<domain>` → IP сервера. Сертификаты Let's Encrypt Caddy выпускает сам через DNS-01 (API Timeweb DNS, секрет `TIMEWEB_DNS_TOKEN`): HTTP-01 и TLS-ALPN на части подсетей Timeweb не проходят (`Caddyfile.prod`, отклонение от §13.1).
9. **Бэкапы:** таймеры systemd из `infra/backup` — по порядку из [infra/backup/README.md](../backup/README.md), раздел «Установка на хост»: переменные и секреты, первый деплой (он же проверяет архив WAL-G), `install.sh`, первая копия. `infra/backup` в релиз (`bundle.sh`) не входит намеренно: юниты ставятся на хост один раз через `sudo` и деплоем не обновляются, а копия в каждом релизе выглядела бы так, будто обновляются. Имя compose-проекта на сервере — `tema-<env>` (`tema-staging`, `tema-prod`).
10. **Сеть compose** `tema-<env>_default`: подсеть `DOCKER_SUBNET`, динамические адреса — только из `DOCKER_IP_RANGE` (верхняя половина), статический `CADDY_IP` — вне этого диапазона. Иначе после перезагрузки хоста адрес Caddy может занять другой контейнер (особенно с мониторингом в той же сети), и Caddy не стартует. `deploy.sh` проверяет это при каждом запуске. IPAM существующей сети Docker не меняет: если сеть создана со старыми настройками, её нужно пересоздать (`deploy.sh compose down`, предварительно остановив мониторинг, затем деплой).

## CI и повторный запуск проверок

В [ci.yml](../../.github/workflows/ci.yml) `lint`, `typecheck`, `test`, `build` и `e2e` выполняются независимо. Postgres и Valkey нужны только `test`; соответствие типов БД миграциям проверяется там же. `build` проверяет size-limit и отсутствие сторонних пакетов в Node-бандлах, сохраняет сборку Mini App артефактом `miniapp-dist` на 30 дней. `lighthouse` скачивает эту сборку. `check` пропускает образы и деплой только после успеха всех проверок.

Для повторного замера того же коммита: Actions → нужный запуск → **Re-run jobs → Re-run failed jobs**. Через CLI:

```sh
gh run rerun <run-id> --failed
```

Например, при падении Lighthouse успешные lint, typecheck, test, build и E2E не повторяются. После успеха Lighthouse продолжаются зависимые джобы, включая образы и деплой staging. Rerun использует прежний коммит и workflow: изменения кода или CI проверяются новым push. Это поведение описано в [документации GitHub](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs).

Отчёты Lighthouse находятся в артефакте `lighthouse-reports-<номер попытки>` даже при успешном замере; traces упавших E2E — в `playwright-reports-<номер попытки>`. Хранятся 7 дней. Скрытый каталог `.lighthouse` включён явно (`include-hidden-files: true`): иначе GitHub не загружает HTML-отчёты.

## Настройки GitHub

**Репозиторий** (Settings → Secrets and variables → Actions):

| Имя | Тип | Что |
|---|---|---|
| `REGISTRY` | variable | полный префикс образов: `tema-registry.registry.twcstorage.ru/tema` (Timeweb), тот же, что в `infra/deploy/<env>.env` |
| `REGISTRY_USERNAME`, `REGISTRY_PASSWORD` | secret | учётка с правом push |
| `NODE_IMAGE`, `CADDY_IMAGE`, `POSTGRES_IMAGE` | variable | базовые образы через зеркало, необязательно |
| `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` | variable / secret | авторизованный pull с Docker Hub, необязательно |

**Ветка `main`** (Settings → Branches / Rulesets): запрет прямого push и force-push, слияние только через PR с зелёным CI [уточнить: сколько одобрений].

**Окружения** `staging` и `prod` (Settings → Environments). Обязательно у **обоих**:
- **Deployment branches and tags → Selected branches and tags → `main`.** Это и есть граница доступа к `DEPLOY_SSH_KEY`. При `workflow_dispatch` GitHub берёт `deploy.yml` из выбранной при запуске ветки, а job с `environment:` можно дописать и в `ci.yml` в PR из ветки этого репозитория. Шаг «Коммит из main» в `deploy.yml` выполняется тем же файлом, который автор ветки может изменить, поэтому он защищает только от ошибки оператора. Без правила окружения любой с правом записи получает ключ, а ключ даёт вход под `deploy` из группы `docker`, то есть root на сервере. На staging это машина, где живёт и dev (§19 п. 1).
- У `prod` дополнительно — **Required reviewers** и **Prevent self-review** [уточнить, кто подтверждает].

Ограничения тарифов GitHub для **приватного** репозитория (документация GitHub, «Deployments and environments»):
- Environments и Deployment branches доступны на Pro, Team и Enterprise;
- Required reviewers (и Prevent self-review) — только на Enterprise. На Free/Pro/Team прод держится на правиле веток окружения и на защите `main`.

[уточнить] Тариф GitHub и сам git-хостинг (PLAN §13.3). Без Pro/Team у приватного репозитория нет правил окружений вовсе, и ключ деплоя доступен любому workflow.

| Имя | Тип | Что |
|---|---|---|
| `DEPLOY_TARGET_ENV` | variable | `staging` или `prod` — для какого окружения эти настройки; выкатка в другое окружение отказывает (`deploy.yml`, «Проверка параметров») |
| `DEPLOY_SSH_HOST`, `DEPLOY_SSH_USER`, `DEPLOY_SSH_PORT` | variable | куда деплоить |
| `DEPLOY_SSH_KNOWN_HOSTS` | variable | вывод `ssh-keyscan -t ed25519 <host>`, сверенный с отпечатком на сервере |
| `DEPLOY_DIR` | variable | по умолчанию `/opt/tema/<env>` |
| `DEPLOY_SSH_KEY` | secret | приватный ключ пользователя `deploy` |

**Пока репозиторий приватный на бесплатном тарифе (с 28.09.2026)** окружений и защиты веток нет: GitHub отвечает «Upgrade to GitHub Pro». Все имена из таблиц выше задаются на уровне репозитория (Settings → Secrets and variables → Actions), `DEPLOY_TARGET_ENV=staging`. CI выкатывает staging, а прод из GitHub не выкатить, пока не будет Pro и окружения `prod` со своими настройками. Ключ деплоя при этом доступен workflow из любой ветки — то есть любому, кто может пушить в репозиторий.

**Ключ CI.** Отдельная пара только для пользователя `deploy`, не личный ключ и не ключ root:
```sh
ssh-keygen -t ed25519 -N '' -C 'github-actions tema-staging' -f ~/.ssh/tema_ci_staging
ssh deploy@<хост> 'cat >> ~/.ssh/authorized_keys' < ~/.ssh/tema_ci_staging.pub
ssh -i ~/.ssh/tema_ci_staging -o IdentitiesOnly=yes deploy@<хост> 'echo ok'   # проверка: ok
ssh-keyscan -t ed25519 <хост>        # → DEPLOY_SSH_KNOWN_HOSTS целиком: «<хост> ssh-ed25519 <ключ>»;
                                     #   отпечаток сверить на сервере:
                                     #   ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```
В `DEPLOY_SSH_KEY` — содержимое `~/.ssh/tema_ci_staging` целиком, со строками `BEGIN`/`END`. Если ключа нет в `authorized_keys` пользователя `deploy`, шаг «Выкатка релиза» падает с `Permission denied (publickey)`, код 255. Повторный `prepare-server.sh` перезаписывает `authorized_keys` пользователя `deploy` ключами root — CI-ключ после него нужно добавить заново.

`REGISTRY` в `infra/deploy/<env>.env` должен совпадать с `vars.REGISTRY`. На сервере нужна учётка registry **только на чтение**: `REGISTRY_USERNAME` и `REGISTRY_PASSWORD` в секретах окружения или разовый `docker login`.

## Эксплуатация

```sh
cd /opt/tema/<env>
current/deploy/deploy.sh status                    # docker compose ps
current/deploy/deploy.sh compose logs -f api-1     # любая команда compose с окружением релиза
current/deploy/deploy.sh rollback                  # вернуть previous
current/deploy/deploy.sh infra                     # пересоздать postgres/valkey после смены образа (простой БД!), затем tema-walg-check
current/deploy/deploy.sh compose exec -T postgres tema-walg-check   # архив WAL-G пишется? (deploy и infra делают это сами)
PULL=0 releases/<sha>/deploy/deploy.sh deploy      # образы уже загружены через docker load
current/deploy/deploy.sh monitoring up -d          # мониторинг (infra/monitoring) — см. ниже
current/deploy/deploy.sh compose run --rm --no-deps migrate node dist/seed.js       # сиды каталога, разово (ниже)
current/deploy/deploy.sh compose exec api-1 node dist/admin-create.js --email <email> --role admin   # админ: только exec, см. «Админка»
```

**Сиды каталога** (плитки, категории, FAQ, тариф, настройки; этап 1.7) запускаются разово на окружение. Они заполняют только пустые таблицы и правки из админки не затирают. Флаги оплаты по умолчанию выключены (миграция и сид, §8.2, §20): их включают в админке, когда способ оплаты готов.

### Мониторинг

`infra/monitoring` входит в релиз (`bundle.sh`), а `deploy.sh monitoring <команда compose>` запускает его compose с теми же env-файлами, что и приложение:
- секреты мониторинга (`PG_EXPORTER_PASSWORD`, `ALERT_TG_BOT_TOKEN`, `GRAFANA_ADMIN_PASSWORD`, `GLITCHTIP_*`, а также общие `VALKEY_PASSWORD` и `TG_RELAY_SECRET`) лежат в том же sops-файле окружения ([infra/secrets/README.md](../secrets/README.md)) и расшифровываются только в tmpfs на время команды;
- несекретные параметры (`MONITORING_PROFILES`, `ALERT_TG_API_URL`, `ALERT_TG_CHAT_ID`, при необходимости `SCRAPE_*`, `*_BIND`, `GRAFANA_*`, `GLITCHTIP_*`) — в `infra/deploy/<env>.env`;
- сеть приложения — `tema-<env>_default` (переопределяется `APP_NETWORK`), профили — `MONITORING_PROFILES` (по умолчанию `agent,server`, раскладки — в [infra/monitoring/README.md](../monitoring/README.md));
- имя compose-проекта — `tema-monitoring-<env>`, у dev — `tema-monitoring`. Тома у каждого свои, `monitoring up -d` staging не трогает мониторинг dev.

**Один мониторинг на машину.** Порты мониторинга на хосте у всех экземпляров одинаковые. Поэтому `monitoring up|start|restart|create|run` отказывается запускаться, если на хосте уже работает мониторинг другого проекта, и называет этот проект. Остановить его: `docker compose -p <проект> stop`. На машине 8 ГБ, где живут и dev, и staging (§19 п. 1), держим один мониторинг: dev или staging — [уточнить].

```sh
current/deploy/deploy.sh monitoring up -d          # запуск или обновление конфигов после деплоя
current/deploy/deploy.sh monitoring ps
current/deploy/deploy.sh monitoring logs -f prometheus
```

Мониторинг монтирует конфиги из каталога релиза, из которого его запустили, поэтому `deploy.sh` этот релиз не удаляет при очистке старых. Деплой приложения мониторинг не перезапускает: новые конфиги мониторинга применяются командой `monitoring up -d`. Мониторинг запускается после первого деплоя: ему нужна сеть приложения.

Ручной деплой без CI (с машины, где есть репозиторий и SSH):
```sh
infra/deploy/bundle.sh staging "$(git rev-parse HEAD)" /tmp/rel
tar -C /tmp/rel -czf - . | ssh deploy@<host> "mkdir -p /opt/tema/staging/releases/<sha> && tar -xzf - -C /opt/tema/staging/releases/<sha>"
ssh deploy@<host> /opt/tema/staging/releases/<sha>/deploy/deploy.sh deploy
```

## Админка

`admin.<domain>`: SPA `apps/admin` и admin API `/api/admin/*` на одном origin (§11, `Caddyfile.prod`). Подробнее про CSP и CORS бакета — [apps/admin/README.md](../../apps/admin/README.md).

### Администраторы

Админов заводит скрипт `admin-create` (`apps/api/scripts/admin-create.ts`, в образе api — `dist/admin-create.js`). На сервере его запускают **в работающем контейнере `api-1`** через `exec`:

```sh
cd /opt/tema/<env>
current/deploy/deploy.sh compose exec api-1 node dist/admin-create.js --email <email> --role admin|moderator
current/deploy/deploy.sh compose exec api-1 node dist/admin-create.js --email <email> --role admin --generate-password
current/deploy/deploy.sh compose exec api-1 node dist/admin-create.js --email <email> --role moderator --reset   # потерян телефон
```

- В `api-1` уже есть всё окружение скрипта: `DATABASE_URL`, `ADMIN_TOTP_KEY` (секрет TOTP шифруется, как у API), `VALKEY_URL` (`--reset` завершает открытые сессии) и `APP_DOMAIN` (подпись `admin.<domain>` в аутентификаторе). Если `api-1` сейчас перезапускается, подойдёт `api-2`.
- Пароль вводится скрытно, дважды: `compose exec` по умолчанию выделяет терминал. С `--generate-password` скрипт придумывает пароль сам и печатает его один раз.
- Секрет TOTP печатается один раз: otpauth-URI и строка для ручного ввода. Их нужно сразу добавить в приложение-аутентификатор.
- **Только `exec`, не `compose run`** (в том числе не `… run --rm migrate node dist/admin-create.js`). Stdout контейнера из `run` пишется в его лог (json-file), а Alloy забирает логи всех контейнеров хоста в Loki (§13.4). Секрет TOTP и сгенерированный пароль лежали бы в Loki весь срок хранения логов. Вывод `exec` в лог контейнера не попадает: это проверено при ревью этапа 1 (Loki 3.7.8, Alloy 1.20.0, конфиг проекта). Правила маскирования в `infra/monitoring/alloy/config.alloy` ловят этот вывод, но это страховка, а не способ запуска.

### Ключ TOTP

`ADMIN_TOTP_KEY` (секрет sops, [infra/secrets/README.md](../secrets/README.md)) обязателен. Без него `docker compose config` в `deploy.sh` падает: в `compose.prod.yaml` стоит `${ADMIN_TOTP_KEY:?}`. API шифрует этим ключом секреты TOTP в `admin_users` (AES-256-GCM). Без ключа секреты лежали бы в БД открытым текстом, и дамп или бэкап БД выдал бы второй фактор. Ключ задают до создания первого админа. Если сменить ключ после этого, вход таких админов отвечает 500, пока каждому не выполнят `--reset`.

### IP allowlist

`ADMIN_IP_ALLOWLIST` в `infra/deploy/<env>.env` — IP или CIDR через пробел, например `203.0.113.0/24 198.51.100.7`. Пусто — вход с любого адреса. Значение читают двое:
- Caddy: `remote_ip` на сайте `admin.<domain>`, первый рубеж (404);
- admin API: второй рубеж (403).

Запятая тоже допустима: API её принимает, а для Caddy точка входа образа (`infra/docker/caddy/entrypoint.sh`) заменяет её пробелом. `/0` не принимается («все адреса» — тогда allowlist просто не задают). `deploy.sh` при каждом запуске проверяет формат и останавливается **до** изменений. Без этой проверки ошибка в значении уронила бы Caddy целиком: все сайты, а не только админку. Проверка (`check_admin_allowlist`) повторяет правила Caddy (Go netip) и API: IPv4 без ведущих нулей, IPv6 с не больше чем одним `::` и без зоны (`%eth0`), префикс 1–32 или 1–128 без ведущих нулей и не пустой. Значение разбирается как у compose: кавычки, ` #комментарий`, `export`.

## Бот в BotFather

Описание («Что умеет этот бот?»), короткое описание, меню команд (`/start`, `/paysupport`, `/terms`) и кнопку меню Mini App бот выставляет сам: задача worker `bot.profile_sync` (PLAN §5.2, §7.1) идёт при каждом релизе, раз в сутки и после правки профиля на странице «Бот» в админке. Кнопка меню ведёт на `https://app.<domain>/?v=<build>` — адрес текущей сборки. В BotFather руками (Bot Settings) — только то, чего нет в Bot API:

| Что | Где | Значение |
|---|---|---|
| Имя | Edit Name | «Корзина» (переименование 03.10.2026; worker заменяет старое имя, сохраняя «тест») |
| Аватар | Edit Botpic | логотип заказчика [ждём ассет] |
| Экран загрузки Mini App | Configure Mini App → Loading Screen | иконка бренда [ждём ассет]; фон `#F8FAFE`, как у приложения (§5.2 шаг 4) |
| Main Mini App | Configure Mini App → Enable Mini App | **включаем** (решение заказчика 30.09.2026: у конкурента он есть — кнопка «Открыть приложение» в профиле бота, 9457). Адрес — `https://app.<domain>/` (staging — `https://app.staging.seller-watcher.ru/`) без `?v=`: BotFather хранит его как есть, а `index.html` отдаётся с `no-cache`, и клиент перепроверяет его при каждом открытии. После включения в профиле бота появится «Открыть приложение», заработают ссылки `https://t.me/<bot>?startapp`. Проверка — открыть профиль бота и нажать кнопку: приложение открывается на главной |

Кнопку меню, заданную в BotFather вручную (так было на staging до этапа 4.1), `bot.profile_sync` заменит: руками её больше не правим.

## Закрытый канал

Ссылку в канал выдаёт worker, когда у пользователя появился доступ (старт триала, оплата), и он же удаляет пользователя из канала, когда доступ кончился (PLAN §7.4, задачи `channel.invite`, `channel.kick`). Вход по ссылке бот видит апдейтом `chat_member`, и worker сразу отзывает ссылку (`channel.revoke`). Руками, один раз на окружение:

1. Канал — **частный**, без публичного username: иначе в него войдут без ссылки.
2. Бот — администратор канала с правами «Добавление участников» (`can_invite_users`) и «Блокировка участников» (`can_restrict_members`). Другие права не нужны.
3. id канала (`-100…`) — в `TG_CHANNEL_ID` файла `infra/deploy/<env>.env`. Узнать id: открыть канал в Telegram Web (`web.telegram.org/a`) — id в адресе после `#`. Пусто — канал выключен, задачи канала ждут в очереди до 14 дней.
4. После выкатки в логе worker — `channel: права бота в канале в порядке`. Ошибка «бот не администратор канала или без прав…» — вернуть права: задачи повторяются около 4 часов. Смену прав на ходу бот пишет в свой лог (апдейт `my_chat_member`).

Владельцу и администраторам канала ссылка не приходит (они уже в канале), и по окончании доступа их не удалить: сценарий канала (§18 п. 7) проверяем на отдельном аккаунте, который в канале не администратор. Имя ссылки в списке ссылок канала — `users.id` без дефисов.

## Бакет фото `tema-<env>-images` (разово)

Бакет с фото каталога. В `uploads/` Uppy кладёт исходники модераторов по presigned URL (§11). Worker задачей `images.process` пишет обработанные копии в `images/` (§10), а исходники не удаляет.

Фото профиля пользователей из Telegram задача `avatars.fetch` кладёт в `avatars/` (§5.4). Прежние фото — сменённые, убранные, фото удалённых пользователей — раз в 10 минут удаляет задача `avatars.cleanup`, если на объект больше никто не ссылается: ключ — хеш содержимого, и одно фото бывает у двоих. Фото профиля — персональные данные, дольше нужного их не храним (152-ФЗ, §15). Поэтому ключу приложения нужно право **удалять** объекты. Проверка тем же клиентом S3, что у worker (запись, чтение метаданных и удаление пробного объекта в `avatars/`): `SOPS_AGE_KEY_FILE=<ключ age> sops exec-env infra/secrets/<env>.env 'node scripts/s3-check.ts <env>'` из корня репозитория. Правила lifecycle ниже на `avatars/` не действуют и не должны: там живые фото.

**CORS** — [apps/admin/README.md](../../apps/admin/README.md), «CORS бакета».

**Lifecycle для `uploads/`.** Исходники нужны только до обработки: она проходит за секунды, повторы при сбоях укладываются в минуты. Хранить их дольше незачем. Кроме того, в исходниках остаётся EXIF, вплоть до геометки телефона: pipeline срезает метаданные только у копии в `images/`. Поэтому для 152-ФЗ их удаляем, чтобы не хранить лишние данные (§15). Правило:
- объекты `uploads/` старше **7 дней** [уточнить срок] удаляются;
- незавершённые multipart-загрузки старше **1 дня** прерываются. Это брошенные загрузки файлов больше 5 МБ, их части иначе лежат и тарифицируются бессрочно.

```json
{
  "Rules": [
    {
      "ID": "uploads-expire",
      "Status": "Enabled",
      "Filter": { "Prefix": "uploads/" },
      "Expiration": { "Days": 7 }
    },
    {
      "ID": "uploads-abort-multipart",
      "Status": "Enabled",
      "Filter": { "Prefix": "uploads/" },
      "AbortIncompleteMultipartUpload": { "DaysAfterInitiation": 1 }
    }
  ]
}
```

Оба правила действуют **только** на префикс `uploads/`. Правило без префикса удалило бы и `images/`, то есть сам каталог.

**Статус: применено** 27.09.2026 в обоих бакетах — `tema-staging-images` и `tema-prod-images` (оба правила выше). Для нового окружения или смены срока — ключом с правами на настройку бакета (панель S3 провайдера), не ключом приложения; `put` заменяет все правила бакета целиком:
```sh
aws s3api put-bucket-lifecycle-configuration --endpoint-url https://s3.twcstorage.ru \
  --bucket tema-<env>-images --lifecycle-configuration file://uploads-lifecycle.json
aws s3api get-bucket-lifecycle-configuration --endpoint-url https://s3.twcstorage.ru --bucket tema-<env>-images
```
Проверка после любой правки — `get-bucket-lifecycle-configuration`: два правила, у обоих `Filter.Prefix = uploads/`. Если API провайдера правило не примет — настроить в панели.

Lifecycle не ограничивает размер загрузки. Admin API не подписывает номер части больше 7 и `complete_multipart` при сумме частей больше 32 МиБ, но модератор со злым умыслом может перезалить часть тем же подписанным URL (он живёт 15 минут) уже после проверки (`apps/api/src/admin/uploads.ts`). Такой объект worker отклонит (`too_large`), а lifecycle удалит его через 7 дней. Квота бакета — [уточнить] у провайдера.

Срок в 7 дней меньше, чем хранится задача `images.process` в очереди (14 дней, `apps/worker/src/jobs/images-process.ts`). Если worker не обрабатывал фото дольше недели (S3 не настроен, worker лежит), задача упадёт с `missing_upload`: исходника уже нет. Тогда фото загружают заново.

## Импорт каталога из Excel (Садовод)

Команда `catalog-import` из образа api (`apps/api/src/catalog-import.ts`, PLAN §9 «Задел под импорт») читает книгу и фото. Поставщиков она заводит выключенными, товары — черновиками, через тот же `CatalogWriter`, что и админка. Фото кладёт в `uploads/` и ставит `images.process`. Правила очистки — в `apps/api/src/catalog/import/sadovod.ts`, соответствие видов товаров категориям — в `sadovod-categories.ts`. Повторный запуск находит загруженное по `external_ref` и дозагружает только недостающее, поэтому после сбоя команду просто запускают снова.

Код команды и миграция `20260930100000_catalog_import_refs` должны быть уже выкачены на окружение. Порядок для staging (для прода — то же с `/opt/tema/prod`):

1. **Папку с книгой и `supply_photos/` — на сервер.** Место на диске (`df -h /`): около 2,2 ГБ под папку, пока идёт запись, и до 4,5 ГБ под кэш пресетов после неё (п. 4). На Mac, из корня репозитория:
   ```sh
   rsync -a --exclude=.DS_Store sadovod/ tema-staging:sadovod/
   ```
   Имена папок с macOS бывают в NFD («й», «ё» — буква и отдельный знак), а пути в книге — в NFC. Команда находит оба написания с коммита 345e240. На более старом коде сухой прогон покажет «нет файла» у всех фото такой папки — её нужно переименовать на сервере в NFC.
2. **Сухой прогон** — ничего не пишет. Отчёт: поставщики в плане и исключённые с причиной, пропущенные строки по причинам, подкатегории, которые будут заведены, недостающие файлы. Числа должны совпасть с прогоном на Mac:
   ```sh
   ssh tema-staging 'cd /opt/tema/staging && current/deploy/deploy.sh compose run --rm --no-deps \
     -v "$HOME/sadovod:/import:ro" api-1 node dist/catalog-import.js sadovod /import --dry-run'
   ```
3. **Пробная запись** — та же команда с `--limit 20` вместо `--dry-run`. В админке: «Товары» со статусом «Черновик», фото переходят из «Обрабатывается» в готовые. Поставщиков (выключенными) и новые подкатегории пробная запись заводит сразу все. Включённая подкатегория видна в Mini App и без товаров, поэтому до публикации она будет пустой.
4. **Полная запись** — та же команда без флагов: 6 300 товаров и 17 тыс. фото в S3 — около 3 минут. Дальше фото обрабатывает worker: по одному и подряд, пока есть очередь. На staging это около 1 с на фото, 17 тыс. — около 5 часов. У каждого фото worker прогревает 8 пресетов, поэтому imgproxy в это время занят почти полностью, а кэш пресетов растёт примерно на 265 КБ на фото, всего около 4,5 ГБ (на staging `IMGCACHE_MAX_SIZE=5g`). Фото, загруженные в админке, обрабатываются раньше фото импорта: у задач импорта приоритет ниже. Ход обработки:
   ```sh
   ssh tema-staging 'cd /opt/tema/staging && current/deploy/deploy.sh compose exec -T -u postgres postgres \
     psql -U tema -d tema -c "SELECT status, count(*) FROM product_images GROUP BY 1"'
   ```
5. **Удалить папку с сервера** сразу после полной записи без ошибок: фото уже в S3, а место нужно кэшу. Понадобится повторный импорт — снова п. 1:
   ```sh
   ssh tema-staging 'rm -rf ~/sadovod'
   ```
6. **Выборочная проверка в админке:** лишнее удалить или убрать в архив.
7. **Публикация.** Черновики с готовым фото становятся опубликованными, их поставщики включаются. Черновики, у которых фото ещё обрабатываются, остаются — повторите команду позже:
   ```sh
   ssh tema-staging 'cd /opt/tema/staging && current/deploy/deploy.sh compose run --rm --no-deps \
     api-1 node dist/catalog-import.js sadovod --publish'
   ```

## Импорт новой партии с готовыми S3-фото

Этот режим добавлен 02.10.2026 (PLAN §9). Он связывает с БД уже обработанные
объекты `images/<sha256>.jpg|png`; локальные пути и повторная загрузка исходников
не нужны. Стандартный `/img` получает фото по сохранённому S3-ключу и готовит
пресеты при запросе. Схема БД и Mini App для этого не меняются.

1. **Подготовить пакет локально**, из корня репозитория. Манифест создаётся при
   обработке/загрузке выбранной партии штатным pipeline; `categories.json` —
   объект `username → {"root": "…", "sub": "…"}`. Для непроверенной категории —
   `null`; магазин останется в отчёте. Следующая партия требует новых данных и
   манифеста, а не правки кода.
   ```sh
   node apps/api/src/catalog-import.ts prepare \
     sadovod/collection_2026-10-02/collected.json \
     --images sadovod/collection_2026-10-02/s3-manifest.json \
     --categories sadovod/collection_2026-10-02/categories.json \
     --batch-id 2026-10-02 \
     --output sadovod/collection_2026-10-02/batch.json
   ```
   Рядом появится `batch.json.report.json`: исключённые магазины, товары,
   неподдерживаемые контакты и исходные ссылки/даты. Пакет содержит только новую
   партию; не запускайте старый Excel-импорт по всей дополненной книге — он может
   вернуть ранее удалённые магазины. В этой партии: 45 магазинов, 1 667 товаров;
   пять магазинов отложены по решению заказчика, две прямо заявленные копии
   брендов исключены. Шесть контактов MAX/Viber без поддерживаемой ссылки
   остаются в отчёте; у этих магазинов есть другие допустимые контакты.
2. **Выкатить код нового CLI**, затем перенести только пакет. Фото уже должны
   находиться в бакете указанного окружения; JSON включает ключи, SHA-256/MD5,
   размер/MIME, ширину/высоту и ThumbHash. Секреты, Telegram-сессии и вся папка
   `sadovod/` на сервер для этого режима не нужны.
   ```sh
   rsync -a sadovod/collection_2026-10-02/batch.json tema-staging:sadovod-batch/
   ```
3. **Сухой прогон на окружении**:
   ```sh
   ssh tema-staging 'cd /opt/tema/staging && current/deploy/deploy.sh compose run --rm --no-deps \
     -v "$HOME/sadovod-batch:/import:ro" api-1 node dist/catalog-import.js batch /import/batch.json --dry-run'
   ```
   Он ничего не пишет в БД, S3 и очередь. Проверяет бакет и HEAD всех уникальных
   изображений: размер, MIME, MD5/ETag. Ошибка останавливает весь импорт до записи.
   Проверяется вся партия даже с `--limit`. Для 9 348 уникальных изображений эта
   проверка требует 9 348 S3-запросов; время зависит от сети.
4. **После проверки отчёта и актуального бэкапа — пробная запись**, та же команда
   с `--limit 20` вместо `--dry-run`. Все магазины создаются выключенными и все
   аватары прикрепляются сразу; лимит ограничивает число товаров из плана,
   включая существующие товары для добавления фото. Фото новых товаров сразу
   `ready`, без очереди обработки. Проверить фото и аватары в админке, цену,
   описание, категорию и контакты; наличие и действующие цены исходных старых
   публикаций автоматически не подтверждаются.
5. **Полная запись** — та же команда без `--limit` и `--dry-run`. Товары остаются
   черновиками. При ошибке записи товара CLI вернёт ненулевой код; товар и новые
   связи фото откатываются вместе. Повторите команду после исправления: уже
   созданные строки находятся по `external_ref`, добавляются только отсутствующие
   фото. Тексты, цены, статусы, категория и контакты существующих записей, готовый
   или ожидающий аватар не перезаписываются. Новые обычные товары не ставят
   `images.process`; для существующего «Горячего» товара сохраняется штатный
   прогрев при добавлении фото. Общие объекты S3 не удаляются при ошибках.
6. **После приёмки — публикация только этой партии**:
   ```sh
   ssh tema-staging 'cd /opt/tema/staging && current/deploy/deploy.sh compose run --rm --no-deps \
     -v "$HOME/sadovod-batch:/import:ro" api-1 node dist/catalog-import.js batch /import/batch.json --publish'
   ```
   Архивные товары и черновики других партий не затрагиваются. Глобальная старая
   команда `sadovod --publish` для этого шага не используется. Проверить Mini App
   с доступом и без: контакты доступны только с подпиской/триалом. После приёмки
   удалить временный пакет с сервера; локальные пакет и отчёт сохранить.

02.10.2026 новый CLI выкачен на staging через PR #6 (`b93d67c`, CI/deploy
успешны). По отдельному поручению заказчика после бэкапа, dry-run и пробы
импортированы и опубликованы 45 магазинов/1 667 товаров, 9 466 связей ready-фото
и 45 аватаров. Проверены метаданные, HTTP изображений и paywall. Приёмка
заказчиком ожидается; пять неоднозначных магазинов не импортированы.
Полный прогон на одноразовой PostgreSQL 18: 45 магазинов, 1 667 товаров,
9 466 связей фото, 45 аватаров; повтор добавил 0. Проверены 9 348 реальных HEAD
объектов S3. Скомпилированный CLI дополнительно проверен сухим прогоном образца
со штатным S3-клиентом. Эти проверки не заменяют серверный dry-run и приёмку.

## Аватары поставщиков

По решению заказчика 01.10.2026 (PLAN §19 п. 59) аватары берём из публичных
Telegram-каналов/контактов книги. Подготовка локально, без токена Telegram:

```sh
node apps/api/src/catalog-avatars.ts prepare sadovod/поставщики_садовод.xlsx sadovod/avatars
```

В папке — фото и `manifest.json` с источниками и SHA-256. Канал имеет приоритет
перед контактным аккаунтом. Общее `og:image` не считается фото профиля;
недоступные фотографии попадают в список `missing`.

Перенести подготовленную папку на сервер через `rsync`, затем сухой прогон:

```sh
ssh tema-staging 'cd /opt/tema/staging && current/deploy/deploy.sh compose run --rm --no-deps \
  -v "$HOME/sadovod-avatars:/import:ro" api-1 node dist/catalog-avatars.js apply /import'
```

Для записи повторить с `--apply`. Загрузка через S3 → CatalogWriter →
`images.process`, с аудитом и обновлением версии каталога. Существующие аватары
и поставщики вне манифеста не меняются. Повторный запуск пропускает готовые и
ожидающие фото. По окончании проверить `avatar_key` / `avatar_upload_key` у
импортированных поставщиков и удалить временную папку на сервере.
01.10.2026 на staging обработаны все 87 аватаров, без ошибок.

## Перенос на managed PostgreSQL Timeweb (предложение)

Статус на 02.10.2026: исследование выполнено, перенос не начат. Заказчик предложил
отдельные БД для stage и prod; сроки создания и тарифы уточняются. Предлагаем
раздельные кластеры PostgreSQL 18 в РФ: staging — 1 vCPU / 2 ГБ RAM,
prod — 2 vCPU / 4 ГБ RAM с пересмотром после нагрузки. Диск и число реплик
выбираются по доступным тарифам, росту каталога и требованиям восстановления.
Для текущей staging-БД (85 МБ) объём фотографий не влияет на размер диска БД:
сами фотографии остаются в S3. Prod создавать перед его запуском, если заказчик
не выберет создание обоих кластеров сразу.

[Timeweb поддерживает PostgreSQL 18](https://timeweb.cloud/docs/dbaas/dbaas-create),
[нужные расширения `unaccent` и `pg_trgm`](https://timeweb.cloud/docs/dbaas/postgresql/extensions)
и [подключение с TLS и сертификатом](https://timeweb.cloud/docs/dbaas/postgresql/connect-to-database).
Это документированная совместимость; успешное выполнение миграций и очереди
на реальном managed-кластере пока не подтверждено. Текущие миграции используют
`uuidv7()`, конфигурацию русского FTS, функции и триггеры; PostgreSQL 18 обязателен.

1. Получить API-доступ к разделу БД и проверить существующие кластеры и тарифы.
   `TIMEWEB_S3_TOKEN` из локального `.env` сейчас имеет доступ к S3 (HTTP 200),
   но `/api/v1/databases` и `/api/v2/presets/dbs` отвечают HTTP 403 `forbidden`.
   Для подготовки создания нужен `TIMEWEB_API_TOKEN` в локальном `.env`.
   Токен управления облаком не передавать контейнерам приложения; подключение
   к самой БД — отдельными учётными данными в SOPS. Стоимость до заказа проверить
   в аккаунте, включая выбранные бэкапы, реплики и сетевой доступ.
2. После выбора конфигурации создать staging-кластер в РФ, отдельную БД и роль;
   настроить расширения, TLS с проверкой сертификата и доступ с VPS. Проверить
   подключение из образов API, worker и migrate. На отдельной пустой проверочной
   БД того же кластера выполнить все миграции, создать схему pg-boss, проверить
   постановку/выполнение задач, русский FTS, триграммы и права роли. Проверочный
   worker не должен использовать боевые токены или запускать платежные задачи.
3. Доработать `compose.prod.yaml` для внешнего `DATABASE_URL`, хранения сертификата
   и отключения зависимости от локального `postgres` в выбранном режиме.
   Сейчас URL жёстко собран из `POSTGRES_*` и хоста `postgres`; одной смены
   секрета недостаточно. Учесть миграции, health и суммарные пулы приложений
   и pg-boss; не превышать лимит соединений выбранного тарифа.
4. Доработать `deploy.sh`: запуск stateful-сервисов и обязательная проверка
   локального WAL-G сейчас привязаны к контейнеру PostgreSQL. Для managed-режима
   нужна проверка его бэкапов и восстановления вместо обхода `WALG_CHECK=warn`.
   [Бэкапы Timeweb](https://timeweb.cloud/docs/dbaas/dbaas-manage/backup) проверить
   восстановлением на отдельную БД; фактический RPO/PITR выбранной конфигурации
   сверить с §13.4. Сохранить независимые зашифрованные логические дампы; текущий
   `tema-backup.sh` также требует адаптации для внешнего подключения.
5. Завершить текущую проверку оплаты/чека, затем согласовать окно переключения
   staging. На финальный дамп остановить запись API, bot и worker; сохранить
   данные приложения вместе с очередями и outbox. Восстановить под нужной ролью,
   проверить количество записей и связи, переключить все процессы на одну БД.
   Не запускать платёжные обработчики одновременно на исходной и новой БД.
6. Проверить каталог/фото, текстовый поиск/WB/корзину, вход, paywall, статусы
   подписок, вебхуки, outbox, очередь и health. После появления новых записей
   в managed-БД простой возврат к старому дампу теряет эти записи: для отката
   требуется обратный перенос в новом окне записи. Старый том сохранять до
   подтверждения переноса. Prod настраивать отдельно; данные staging с
   контрольными оплатами и тестовыми пользователями в prod не копировать.

Кластеры не заказывались; соединения, миграции, восстановление и переключение
из этого списка пока не проверены. Текущий staging продолжает работать с
PostgreSQL в Docker.

## Заметки

- **Ассеты Mini App прошлых релизов** копятся в томе `app_assets` 30 дней (`ASSETS_RETENTION_DAYS`). У открытого приложения старый `index.html` продолжает грузить свои чанки.
- **Память worker.** Бюджет декодирования картинок = `WORKER_MEMORY` − 160 МБ (`IMAGE_PROCESS_RESERVE_BYTES`, `apps/worker/src/images/pipeline.ts`): staging (256m) — 96 МБ, прод (1g) — 864 МБ. Фото сверх бюджета получает failed с подсказкой уменьшить разрешение. На staging предел — примерно 11 Мп для прогрессивного JPEG, 4 Мп для AVIF (3 Мп при 10/12 битах), 12,5 Мп для PNG/WebP с альфой; обычный JPEG до 50 Мп проходит всегда. Если на staging нужны файлы крупнее, поднимите `WORKER_MEMORY` до 512m.
- **CSP** собирается при сборке образа caddy из `apps/miniapp/dist/csp-hashes.json` (`infra/docker/caddy/gen-csp.mjs`), поэтому хеши всегда соответствуют `index.html` в том же образе.
- **При каждом деплое пересоздаются** caddy, imgproxy и imgcache: это доли секунды недоступности статики и `/img`. Кэш картинок живёт в томе и не теряется.
- **Мониторинг** (Prometheus, Grafana, Loki, GlitchTip) — отдельный compose в `infra/monitoring`, запуск — `deploy.sh monitoring` (выше). Метрики Caddy отдаёт внутренний сайт `:9180` (`Caddyfile.prod`), его порт не публикуется; admin API Caddy наружу не открыт.
- **Логи контейнеров** приложения (`compose.prod.yaml`) и мониторинга пишутся драйвером `json-file` с ротацией (20 МБ × 5). Исключение — шлюз алертов tg-alert-gw: `logging: driver: none`, как у ретранслятора, потому что в URI Bot API токен бота ([infra/monitoring/README.md](../monitoring/README.md), «Шлюз алертов»).
- **Архив WAL-G** проверяется сам: `deploy` — перед миграциями, `infra` — после пересоздания postgres. Вручную: `current/deploy/deploy.sh compose exec -T postgres tema-walg-check` (`OK, сегмент … в архиве`).

### Проверка переименования в «Корзина»

После штатного деплоя и миграции `20261003120000_brand_korzina` проверить Mini App, админку, лендинг, тариф/FAQ и редакции документов `2026-10-03.korzina`. Worker `bot.profile_sync` обновляет прежний бренд в имени бота, описаниях и названии закрытого канала; проверить default/ru-имя в Telegram, название закрытого канала и заголовок Main Mini App через BotFather. Username/URL бота и технические имена контейнеров, БД, S3 и namespace не меняются. Старые документы/согласия/платежи остаются историческими. PNG в игнорируемом `logo/` — прежние исходники; новый логотип/баннеры требуют ассетов нового бренда. На staging 03.10.2026 (PR #8, main `82dfde1`) миграция, default-имя «Корзина тест» (ru-override отсутствует) и канал «Корзина тест канал» подтверждены. Заголовок/загрузочный экран Main Mini App и внешние графические ассеты в Telegram требуют ручной проверки; prod не выкатывался.
