> С 03.10.2026 PostgreSQL/Valkey, включая хранилища GlitchTip, вынесены из серверного
> Compose в managed Timeweb. Нужны PG_EXPORTER_URL, VALKEY_URL, GLITCHTIP_DATABASE_URL и
> GLITCHTIP_VALKEY_URL; [текущий ранбук](../deploy/MANAGED.md#мониторинг-и-резервные-копии).
> Старые инструкции внутренних БД/queries WAL-G ниже — архив. Активный Prometheus не
> загружает legacy WAL-G правила. Мониторинг/бэкапы managed-кластеров ещё не приняты.

# Мониторинг

Здесь собрана наблюдаемость по PLAN §13.1 и §13.4: метрики, логи, ошибки и алерты. Все данные хранятся в РФ, внешних SaaS нет (§4, принцип 1; §15).

| Компонент | Зачем | Хранение |
|---|---|---|
| Prometheus v3.15 | метрики, правила алертов | 30 дней, не больше 8 ГБ |
| Alertmanager v0.34 | маршрутизация алертов: Telegram-чат админов через ретранслятор, email [уточнить] | — |
| tg-alert-gw (Caddy 2.11) | шлюз алертов в Telegram: хранит токен бота алертов и `X-Relay-Key`, логов нет | — |
| Grafana 13.2 | дашборды; источники Prometheus, Loki и Alertmanager подключаются через provisioning | — |
| Loki 3.7 | логи контейнеров | 14 дней [уточнить] |
| Grafana Alloy v1.20 | сбор логов docker → маскирование → Loki. Promtail устарел | — |
| GlitchTip 6.2 | ошибки приложений (Sentry SDK) со своими PostgreSQL 18 и Valkey 9 | 30 дней |
| node-exporter, cAdvisor, postgres-exporter, redis-exporter | хост, контейнеры, PostgreSQL, Valkey | — |

Итого на диске при ~12 контейнерах — единицы гигабайт, в пределах 150 ГБ. Логи Docker у всех сервисов, кроме tg-alert-gw, ротируются (json-file, 20 МБ × 5).

## Раскладки

[`compose.yaml`](compose.yaml) один на обе раскладки, их различают профили. Мониторинг можно держать на том же VPS или на отдельной VM (§13.1). Отдельная VM лучше: мониторинг на том же хосте не сообщит о падении самого хоста.

| Профиль | Где работает | Сервисы |
|---|---|---|
| `agent` | всегда на VPS приложения | node-exporter, cadvisor, postgres-exporter, redis-exporter, alloy |
| `server` | там, где хранятся данные мониторинга | prometheus, alertmanager, tg-alert-gw, grafana, loki, glitchtip (+ glitchtip-postgres, glitchtip-valkey) |

## Запуск

**Staging и прод на одном VPS с приложением** (прод по умолчанию, §19 п.1). Только через `deploy.sh`: `infra/monitoring` входит в релиз, запуск — из него ([infra/deploy/README.md](../deploy/README.md), «Мониторинг»):

```sh
cd /opt/tema/<env>
current/deploy/deploy.sh monitoring up -d        # запуск и применение новых конфигов
current/deploy/deploy.sh monitoring ps
```

- Несекретные параметры (`MONITORING_PROFILES`, `ALERT_TG_API_URL`, `ALERT_TG_CHAT_ID`, при необходимости `SCRAPE_*`, `*_BIND`, `*_PORT`, `GRAFANA_*`, `GLITCHTIP_*`) лежат в `infra/deploy/<env>.env`.
- Секреты (раздел «Секреты» ниже) лежат в sops-файле окружения `infra/secrets/<env>.env`. `deploy.sh` расшифровывает их только в tmpfs на время команды (§13.3). Расшифрованный файл секретов на диске и `--env-file` с ним не нужны.
- Пути к конфигам в [`compose.yaml`](compose.yaml) (`./prometheus`, `./alloy`, `./postgres-exporter`, …) заданы относительно его каталога. `bundle.sh` кладёт каталог в релиз целиком, `deploy.sh` указывает его как `--project-directory`.
- Имя compose-проекта — `tema-monitoring-<env>`, у dev — `tema-monitoring` (`name:` в `compose.yaml`). Тома у каждого проекта свои.

**Один мониторинг на машину.** У всех экземпляров одинаковые порты на хосте (таблица ниже), а agent-часть и так видит весь хост. Поэтому `deploy.sh monitoring up|start|restart|create|run` отказывается работать, если на хосте уже запущен мониторинг другого проекта: dev `tema-monitoring` или соседнего окружения. Он называет этот проект, и его можно остановить: `docker compose -p <проект> stop` (тома сохранятся). На общей машине dev + staging (§19 п. 1) нужно выбрать, чей мониторинг держим: dev или staging — [уточнить].

**Без `deploy.sh`** — только там, где нет релиза приложения: VM мониторинга (профиль `server`) или ручная проверка. На VPS staging и прода так не запускать: проект получит имя dev `tema-monitoring`, и проверки соседнего мониторинга не будет. Секреты передаются из sops прямо в окружение процесса, расшифрованный файл на диске не появляется. Несекретные параметры лежат в обычном env-файле:

```sh
# VM мониторинга (agent на VPS приложения запускает deploy.sh с MONITORING_PROFILES=agent)
sops exec-env <sops-файл секретов VM> \
  'COMPOSE_PROFILES=server docker compose -p tema-monitoring-<env> -f infra/monitoring/compose.yaml --env-file <несекретный env-файл> up -d'
```

Команды `ps`, `logs` и `down` видят сервисы только с включёнными профилями. Задайте тот же `COMPOSE_PROFILES`, иначе compose «не найдёт» контейнеры. `deploy.sh monitoring` задаёт профили сам.

### Порты на хосте

Всё публикуется только на `127.0.0.1` (адрес меняют переменные `*_BIND`). Порты не пересекаются с приложением dev (`infra/compose.yaml`: 5432, 6379, 8080, 8081, 8443; API — 3000, Vite — 5173) и staging (наружу только Caddy 80/443). Поэтому один мониторинг можно держать на машине рядом с dev и staging. Второй мониторинг на ту же машину не встанет, см. «Один мониторинг на машину».

| Сервис | Порт на хосте | Переменные |
|---|---|---|
| Grafana | 3001 | `GRAFANA_BIND`, `GRAFANA_PORT` |
| GlitchTip | 8000 | `GLITCHTIP_BIND` |
| Prometheus | 9090 | `PROMETHEUS_BIND` |
| Alertmanager | 9093 | только `127.0.0.1` |
| Loki | 3100 | `LOKI_BIND` |
| node-exporter / cAdvisor / postgres-exporter / redis-exporter / Alloy | 9100 / 9338 / 9187 / 9121 / 12345 | `EXPORTERS_BIND`, для cAdvisor ещё `CADVISOR_PORT` |
| tg-alert-gw | не публикуется | — |

### Настройка отдельной VM

Между VPS приложения и VM мониторинга нужна внутренняя сеть провайдера (VPC) [уточнить]. Наружу порты не открываются. Порядок:

1. **На VPS приложения** задать `EXPORTERS_BIND=<внутренний IP VPS>` и `LOKI_PUSH_URL=http://<внутренний IP VM>:3100/loki/api/v1/push`.
2. **На VM мониторинга** задать:
   - `SCRAPE_NODE`, `SCRAPE_CADVISOR`, `SCRAPE_POSTGRES`, `SCRAPE_VALKEY`, `SCRAPE_ALLOY` — внутренний адрес VPS с портами 9100, `CADVISOR_PORT` (по умолчанию 9338), 9187, 9121 и 12345;
   - `SCRAPE_API` — оба процесса API через запятую, порт 3000 (в `compose.prod.yaml` он не публикуется — как у Caddy, [уточнить при переходе на VM]);
   - `SCRAPE_CADDY` — адрес метрик Caddy. Порт 9180 в `compose.prod.yaml` не публикуется, поэтому для VM его нужно опубликовать на внутреннем IP VPS [уточнить при переходе на VM]. До этого — `SCRAPE_CADDY=` (цель выключена);
   - `LOKI_BIND=<внутренний IP VM>`;
   - `GLITCHTIP_BIND=<внутренний IP VM>` — туда приложения шлют ошибки;
   - `APP_NETWORK_EXTERNAL=false` — сети приложения на VM нет, compose создаст пустую.
3. **Файрвол:** порты открыты только для адреса соседней машины.
4. **Ретранслятор:** IP VM добавить в `RELAY_ALLOW_IPS` ретранслятора, иначе алерты в Telegram не дойдут (§13.2). В логе Alertmanager это видно как «ретранслятор ответил 403».
5. **Секреты:** у VM нет ни релиза приложения, ни ключа age окружения. Ей нужен свой sops-файл со своим ключом [уточнить раскладку], запуск — через `sops exec-env` (выше).

## Что нужно на VPS приложения

- **Сеть приложения.** Экспортеры, Prometheus и GlitchTip подключаются к сети compose-проекта приложения. Её имя задаётся в `APP_NETWORK`:
  - по умолчанию `tema_default` — это сеть dev-проекта `tema`;
  - для `infra/compose.prod.yaml` — `tema-prod_default` или `tema-staging_default`, `deploy.sh monitoring` подставляет её сам.
- **Пароль Valkey.** redis-exporter берёт его из `VALKEY_PASSWORD` — это тот же секрет, что `--requirepass` в `compose.prod.yaml`.
- **Роль для postgres-exporter.** Отдельная роль с минимальными правами, пароль — `PG_EXPORTER_PASSWORD`. `pg_monitor` нужен и встроенным метрикам, и своей выборке [`postgres-exporter/queries.yaml`](postgres-exporter/queries.yaml) (очередь архивации WAL, `pg_ls_archive_statusdir()`). Роль создаётся один раз или миграцией:

  ```sql
  CREATE ROLE monitoring LOGIN PASSWORD '<из sops>';
  GRANT pg_monitor TO monitoring;
  ```

- **Метрики API.** `GET /metrics` на порту API (`apps/api/src/metrics.ts`); Caddy отдаёт наружу только `/api` и `/pay`, поэтому путь внутренний. Цели по умолчанию — `api-1:3000,api-2:3000` через сеть приложения, dev (API на хосте) — `SCRAPE_API=host.docker.internal:3000`, `SCRAPE_API=` отключает. Пока там RUM Mini App (PLAN §5.3): `tema_rum_seconds{metric="fcp|lcp|inp|ttfb",platform}` и `tema_rum_cls{platform}`, `platform` — клиент Telegram (`tgWebAppPlatform`: android, ios, tdesktop, macos, weba, webk, unigram, other). p75 LCP по клиентам: `histogram_quantile(0.75, sum by (le, platform) (rate(tema_rum_seconds_bucket{metric="lcp"}[1h])))`. Счётчики — в памяти процесса: после перезапуска API начинаются с нуля, `rate()` это учитывает.
- **Метрики Caddy.** Уже настроены, в Caddyfile ничего добавлять не нужно. И в [`infra/caddy/Caddyfile.prod`](../caddy/Caddyfile.prod), и в [`infra/caddy/Caddyfile.dev`](../caddy/Caddyfile.dev) есть глобальная опция `metrics` и отдельный внутренний сайт `:9180`. Цель по умолчанию — `caddy:9180` через сеть приложения, одинаково для dev (`tema_default`) и staging/прода (`tema-<env>_default`). Порт 9180 не публикуется ни в `compose.prod.yaml`, ни в `infra/compose.yaml`. Admin API Caddy наружу не открываем: через него можно менять конфигурацию. `SCRAPE_CADDY=` (пусто) отключает цель.
- **Каталог textfile для метрик бэкапов** — `NODE_EXPORTER_TEXTFILE_DIR`, по умолчанию `/var/lib/node_exporter/textfile`. Его создаёт `infra/backup/install.sh`.
- **Версия Docker Compose ≥ 2.24.4:** нужны `configs.content`, `secrets.environment` и, для `check.sh`, теги `!override` и `!reset`.

## Секреты

Все секреты мониторинга лежат в sops-файле окружения `infra/secrets/<env>.env` вместе с секретами приложения ([infra/secrets/README.md](../secrets/README.md)). В контейнеры они попадают файлами `/run/secrets/*` (docker secrets из env). Значения генерируются так же, как у приложения: только hex.

| Переменная | Профиль | Кто использует | Как получить |
|---|---|---|---|
| `PG_EXPORTER_PASSWORD` | agent | postgres-exporter, роль `monitoring` | `openssl rand -hex 32`; тот же пароль — в `CREATE ROLE monitoring` |
| `VALKEY_PASSWORD` | agent | redis-exporter | **общий с приложением** (`--requirepass`) |
| `ALERT_TG_BOT_TOKEN` | server | tg-alert-gw | BotFather. По умолчанию **отдельный бот алертов**, не `BOT_TOKEN` основного бота [уточнить у заказчика]. Боту нужно только право писать в чат админов |
| `TG_RELAY_SECRET` | server | tg-alert-gw, заголовок `X-Relay-Key` | **общий с приложением**, равен `RELAY_KEY` ретранслятора (§13.2) |
| `GRAFANA_ADMIN_PASSWORD` | server | Grafana | `openssl rand -hex 24`. Применяется только при первом запуске. Сменить позже — `grafana cli admin reset-admin-password` |
| `GLITCHTIP_SECRET_KEY` | server | GlitchTip (Django) | `openssl rand -hex 32` |
| `GLITCHTIP_DB_PASSWORD` | server | GlitchTip и его PostgreSQL | `openssl rand -hex 32` |
| `GLITCHTIP_EMAIL_URL` | server | GlitchTip, SMTP с логином и паролем в URL | когда появится SMTP [уточнить] |

Почему по умолчанию отдельный бот: у бота алертов нет доступа к пользователям и платежам основного бота. Если его токен утечёт, скомпрометирован только чат админов. Кроме того, алерты не расходуют лимиты отправки основного бота. Секреты бэкапов перечислены в [infra/backup/README.md](../backup/README.md), раздел «Секреты».

## Доступ

По умолчанию всё публикуется только на `127.0.0.1`. Заходить через SSH-туннель:

```sh
ssh -N -L 3001:127.0.0.1:3001 -L 8000:127.0.0.1:8000 -L 9090:127.0.0.1:9090 -L 9093:127.0.0.1:9093 <vps>
# Grafana http://localhost:3001 · GlitchTip http://localhost:8000 · Prometheus :9090 · Alertmanager :9093
```

Публиковать Grafana и GlitchTip через поддомены (Caddy, TLS, ограничение по IP или SSO) — [уточнить]. Если решим публиковать, поменять `GRAFANA_ROOT_URL`, `GLITCHTIP_DOMAIN` и `GLITCHTIP_ALLOWED_HOSTS`.

## Логи и персональные данные (§13.4, §15)

- Логи приложений (pino → stdout) и остальных контейнеров Alloy читает через docker API. Метки: `container`, `service`, `project`, `host`.
- Контейнеры с меткой `tema.logs=off` (сейчас это tg-alert-gw с `logging: driver: none`) Alloy пропускает. У них Docker не хранит вывод, и без фильтра Alloy каждые 5 секунд писал бы ошибку чтения.
- **initData, email и токены в логи не пишем.** Основная защита — `redact` в pino в самих приложениях. Alloy — страховка: [`alloy/config.alloy`](alloy/config.alloy), блок `loki.process "redact"` маскирует:
  - значения JSON-полей `authorization`, `cookie`, `password`, `secret`, `token`, `x-relay-key`, `initData`;
  - `tma …`, `Bearer …`, `Basic …`;
  - параметры initData: `initData`, `tgWebAppData`, `user=%7B…`, `hash`, `signature`;
  - токен бота, в том числе внутри `/bot<token>/`;
  - секретные ключи ЮKassa `live_…` и `test_…`;
  - email.
- Маскирование проверяется на [`alloy/testdata/redact-input.log`](alloy/testdata/redact-input.log) скриптом `check.sh`.

## GlitchTip

- Запущен одним процессом: HTTP и очередь задач (`run-all-in-one.sh`). Отдельный контейнер-воркер upstream убрал из основной ветки, поэтому его не заводим.
- Функции логов и uptime в GlitchTip выключены: логи идут в Loki, uptime — внешний сервис.
- Первый администратор (регистрация закрыта):

  ```sh
  current/deploy/deploy.sh monitoring exec glitchtip ./manage.py createsuperuser
  ```

  Затем создать организацию и проекты `api`, `bot`, `worker`.
- **DSN для приложений.** Приложения на том же VPS шлют события в `http://<ключ>@glitchtip:8000/<id>` через сеть приложения. SDK настраивать с `sendDefaultPii: false`.
- **Ошибки фронтенда** из Mini App — [уточнить]. CSP разрешает только `connect-src 'self'` (§13.1), поэтому события пойдут только через свой эндпоинт на `app.<domain>/api` (опция `tunnel` в Sentry SDK).
- **SMTP** для приглашений и уведомлений — [уточнить]. Задаётся через `GLITCHTIP_EMAIL_URL` (например, `smtp+tls://user:pass@host:587`). Пока значение пустое, email выключен.

## Алерты

- **Правила** лежат в [`prometheus/rules/tema.yml`](prometheus/rules/tema.yml), unit-тесты — в [`prometheus/tests/tema.test.yml`](prometheus/tests/tema.test.yml). Сейчас работают три правила:
  - `TargetDown` — цель недоступна дольше 2 минут;
  - `WalArchiveFailing` — очередь архивации WAL стоит (§13.4, «не выполнен бэкап»). Закрытый сегмент ждёт `archive_command` дольше 5 минут на протяжении 5 минут подряд, плюс `for: 5m`: срабатывает примерно через 15 минут после начала сбоя. Метрика `pg_archive_ready_oldest_age_seconds` — возраст самого старого файла `.ready`, своя выборка [`postgres-exporter/queries.yaml`](postgres-exporter/queries.yaml). Счётчики `pg_stat_archiver` для этого не годятся: при недоступном S3 одна попытка `wal-g wal-push` длится 16–22 минуты, ошибки прибавляются раз в ~20 минут, и правило по ним мигало firing/resolved. Зависший `archive_command` счётчик ошибок не меняет вовсе, а возраст последнего успеха растёт и на простое БД. Короткий сбой S3, который WAL-G пережил повторами, алерта не вызывает. Пропуск сборов ложного resolved не даёт (`min_over_time`);
  - `WalArchiveQueueMetricsMissing` (warning) — экспортер работает, но метрики очереди нет 15 минут: у роли `monitoring` нет `pg_monitor` или новая версия экспортера убрала `--extend.query-path` (флаг помечен DEPRECATED). Без метрики `WalArchiveFailing` молчит.

  Черновики остальных алертов §13.4 лежат там же, полностью алерты делаются на этапе 9.3.
- **Маршрутизация** (`configs.alertmanager_config` в `compose.yaml`): Alertmanager → tg-alert-gw → ретранслятор `ALERT_TG_API_URL` → Telegram-чат `ALERT_TG_CHAT_ID`. Email — закомментированная заглушка до решения по SMTP [уточнить].
- Пока `ALERT_TG_CHAT_ID` не задан (чат админов — [уточнить]), конфиг Alertmanager невалиден, и Alertmanager не стартует. Prometheus при этом работает.

### Шлюз алертов tg-alert-gw

Токен бота передаётся в URI Bot API (`/bot<token>/sendMessage`). При сетевой ошибке Alertmanager пишет этот URI целиком в свой лог на каждой попытке. Это происходит как раз тогда, когда ретранслятор недоступен (§13.2, ТСПУ). Поэтому у Alertmanager нет ни токена, ни `X-Relay-Key`:

- Alertmanager шлёт `sendMessage` в шлюз с заглушкой `alertmanager` вместо токена;
- шлюз ([`tg-alert-gw/Caddyfile`](tg-alert-gw/Caddyfile)) подставляет настоящий токен и `X-Relay-Key` из `/run/secrets` и проксирует запрос в ретранслятор. Другие методы Bot API через шлюз недоступны;
- у шлюза логов нет совсем, как у ретранслятора: `log default { output discard }` и `logging: driver: none`.

**`ALERT_TG_API_URL` обязателен.** Это адрес ретранслятора, обычно первый из `TG_API_ROOTS`: `https://tg-relay.<domain>`, без пути и `/` на конце. Проверку делает [`tg-alert-gw/entrypoint.sh`](tg-alert-gw/entrypoint.sh), а не `${…:?}` в compose: иначе compose требовал бы переменную и для профиля `agent`. Шлюз не проксирует, если адрес:

- пустой;
- указывает на `api.telegram.org` — из РФ он недоступен, а `X-Relay-Key` ушёл бы в Telegram;
- задан не по `https://`. Исключение — имя сервиса docker без точек, это нужно для `check.sh`;
- содержит путь.

Шлюз также не проксирует, если пуст один из секретов.

**Диагностика доставки.** Все ошибки видны в логе Alertmanager (`deploy.sh monitoring logs alertmanager`), секретов в нём нет:

| В логе Alertmanager | Что делать |
|---|---|
| `tg-alert-gw: нет ответа от ретранслятора …` | ретранслятор недоступен с этой машины: DNS, сеть, TLS, блокировка. Запасной ретранслятор — `ALERT_TG_API_URL` из `TG_API_ROOTS` |
| `tg-alert-gw: ретранслятор ответил 403 …` | IP машины не в `RELAY_ALLOW_IPS` или `TG_RELAY_SECRET` ≠ `RELAY_KEY` |
| `tg-alert-gw: ALERT_TG_API_URL …` или `пустой секрет …` | ошибка конфигурации. Шлюз в этом режиме `unhealthy` в `ps` |
| `telegram: … chat not found (400)` и прочие ответы Bot API | неверный `ALERT_TG_CHAT_ID` или бот не добавлен в чат |

Метрика `alertmanager_notifications_failed_total{integration="telegram"}` считает неудачные отправки (job `alertmanager`).

## Внешняя uptime-проверка (§13.1)

Внешняя проверка нужна потому, что мониторинг на том же VPS не увидит падения самого хоста. Сервис — [уточнить]. Он должен работать вне нашей инфраструктуры и вне ретранслятора: на ретрансляторе других сервисов быть не должно (§13.2). Подойдёт внешний сервис мониторинга сайтов или Uptime Kuma на отдельной машине. Персональные данные сервис не получает: проверяются только публичные URL без токенов.

| Проверка | Запрос | Успех |
|---|---|---|
| Mini App (`app`) | `GET https://app.<domain>/` | 200 и маркер SPA в HTML [уточнить маркер после этапа 0.7]; TLS-сертификат действителен ещё ≥ 14 дней |
| API | `GET https://app.<domain>/api/health` | 200, тело — по контракту `apps/api` |
| Оплата (`pay`) | `GET https://app.<domain>/pay/<проверочный путь>` без перехода по редиректу | ответ самого редиректора, а не 5xx или таймаут: цепочка Caddy → api → `/pay` жива [уточнить путь и код у `apps/api`] |

Режим проверок:

- **Частота** — раз в минуту, таймаут 10 с.
- **Точки проверки** — не меньше двух: из РФ (трафик пользователей без VPN) и из-за рубежа (пользователи с VPN приходят с зарубежных IP, §4).
- **Условие алерта** — две неудачи подряд из разных точек.
- **Каналы уведомлений** — те же, что у Alertmanager: Telegram-чат админов и email.

Доступность ретранслятора (§13.4) внешний сервис проверить не может: у ретранслятора IP allowlist. Её проверяют с VPS в РФ через health-check `TG_API_ROOTS` в боте, метрика появится вместе с `/metrics`.

## Проверка конфигов

```sh
infra/monitoring/check.sh
```

Скрипт использует те же образы, что `compose.yaml`, и проверяет:

- `docker compose config`;
- `promtool`: конфиг вместе с целями, собранными из env, и unit-тесты правил;
- postgres-exporter с [`postgres-exporter/queries.yaml`](postgres-exporter/queries.yaml) на временном PostgreSQL под ролью с одним `pg_monitor`: метрики `pg_archive_ready_*` для `WalArchiveFailing` на месте (флаг `--extend.query-path` помечен DEPRECATED, поэтому проверяем при каждом обновлении образа);
- `amtool check-config` для собранного конфига Alertmanager и то, что секретов в нём нет;
- `loki -verify-config`;
- `alloy validate` и `alloy fmt`;
- прогон маскирования логов через настоящий `loki.process`;
- tg-alert-gw:
  - какие адреса `ALERT_TG_API_URL` шлюз отвергает;
  - живую доставку в отдельном compose-проекте `tema-monitoring-check-<pid>` (Alertmanager → шлюз → заглушка ретранслятора): настоящий токен и `X-Relay-Key` доходят до ретранслятора;
  - понятные ошибки в логе Alertmanager при 403, недоступном ретрансляторе и неверном адресе;
  - что токена и ключа в логе нет.

Живые проверки не трогают запущенный мониторинг и dev-окружение и удаляют за собой контейнеры, сети и тома.

## Образы

- Версии зафиксированы тегами, образ tg-alert-gw — ещё и digest (тот же, что у ретранслятора `infra/relay`).
- Docker Hub тянуть через зеркало с авторизованным pull (§13.3).
- cAdvisor публикуется только в `gcr.io`, доступность из РФ — [уточнить]. При проблемах переложить образ в свой registry.
