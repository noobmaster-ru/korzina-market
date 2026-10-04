# Managed PostgreSQL/Valkey и новый CI/CD — 03.10.2026

Решение заказчика: `dev` → stage автоматически, `main` → prod автоматически после успешного CI (последнее уточнение заказчика 03.10.2026).
Приложение остаётся в Docker на VPS; PostgreSQL/Valkey живут в отдельных сервисах Timeweb в РФ.
Локальная dev-инфра и одноразовые БД тестов продолжают работать в контейнерах.

| Окружение | Ветка | VPS | PostgreSQL | Redis/Valkey |
|---|---|---|---|---|
| stage | dev | 5.42.107.126 | 176.57.214.76 | 185.233.187.100 |
| prod | main | 195.58.34.191 | 94.198.216.96 | 147.45.109.56 |

## Проверенный результат 03.10.2026

Stage перенесён на managed PostgreSQL/Valkey и @korzina_market_test_bot. CI 37133648482 и
Deploy 37134320534 для `61ed865` успешны. Семь app-сервисов healthy; новые app/landing/admin
имеют доверенный HTTPS. Bootstrap, каталог/фото, ограничения доступа и оба поиска WB проверены
на новом app-домене. `STAGE_DEPLOY_ENABLED=true` выставлен; приёмка владельцем в Telegram открыта.

Владелец слил PR #9 в main144425d; первый prod CI/автодеплой37135907901 успешен. Семь
app-сервисов healthy, getMe/menu button/managed preflight/миграции/seed подтверждены. Prod app/root/admin получили
доверенные сертификаты16:33UTC, внешние Mini App/health/admin/offer/privacy200. Первый seed создал базовые настройки;
каталог добавлен отдельно 03.10.2026, см. «S3 и каталог prod» ниже.
Stage пользователей и оплаты в prod не копировали.
С 04.10 ежедневные managed-дампы настроены и проверены, исторические архивы перенесены.
PITR/ретеншн/provider restore test, приватные сети, мониторинг, ЮKassa и замена прокси
остаются открытыми.
Подробные доказательства переноса и ограничения — в последнем разделе этого ранбука.

## Настройки GitHub

Settings → Secrets and variables → Actions. Все имена ниже — **уровня репозитория**; при таком
варианте не нужны платные функции Environments. `environment: staging/prod` оставлен для истории
деплоев. Если тариф позволяет, дополнительно ограничить ветки окружений: staging только `dev`,
prod только `main`; защитить обе ветки PR и обязательной проверкой `проверки CI`.
Проверки workflow предотвращают ошибки оператора; защищённые ветки/окружения ограничивают доступ
к ключам. Участник с правом менять workflow и использовать repo secrets может изменить проверки.

| Variable | Stage | Prod |
|---|---|---|
| `STAGE_DEPLOY_SSH_HOST` / `PROD_DEPLOY_SSH_HOST` | `5.42.107.126` | `195.58.34.191` |
| `STAGE_DEPLOY_SSH_USER` / `PROD_DEPLOY_SSH_USER` | `deploy` | `deploy` |
| `STAGE_DEPLOY_SSH_PORT` / `PROD_DEPLOY_SSH_PORT` | `22` | `22` |
| `STAGE_DEPLOY_SSH_KNOWN_HOSTS` / `PROD_DEPLOY_SSH_KNOWN_HOSTS` | полный known_hosts stage | полный known_hosts prod |
| `STAGE_DEPLOY_DIR` / `PROD_DEPLOY_DIR` (необязательно) | `/opt/tema/staging` | `/opt/tema/prod` |
| `STAGE_REGISTRY` / `PROD_REGISTRY` | hostname stage-реестра + `/korzina` | hostname prod-реестра + `/korzina` |
| `STAGE_DEPLOY_ENABLED` | `false` до переноса, затем `true` | не используется |

Secrets: **`STAGE_DEPLOY_SSH_KEY`**, **`PROD_DEPLOY_SSH_KEY`** — разные приватные SSH-ключи,
публичная часть каждого должна быть в `~deploy/.ssh/authorized_keys` соответствующего сервера.
Существующий stage `DEPLOY_SSH_KEY` перенести под новое имя. Его `DEPLOY_SSH_KNOWN_HOSTS` перенести
в `STAGE_DEPLOY_SSH_KNOWN_HOSTS`; prod host key получить отдельно и сверить через консоль сервера.
Старые `DEPLOY_SSH_*`, `DEPLOY_TARGET_ENV`, `DEPLOY_DIR` новый workflow не читает; удалять после
проверки новых настроек. Не копировать stage host key в prod.

Заказчик оставляет **два реестра**: `stage-korzina-registry` и `prod-korzina-registry`.
Для каждого нужны точный hostname из панели Timeweb и namespace образов, например `/korzina`;
display name не гарантирует адрес. В GitHub — secrets `STAGE_REGISTRY_USERNAME`,
`STAGE_REGISTRY_TOKEN`, `PROD_REGISTRY_USERNAME`, `PROD_REGISTRY_TOKEN` (push-учётки).
На VPS — канонические `REGISTRY_USERNAME`/`REGISTRY_PASSWORD` своего реестра в SOPS, желательно
только pull. Адрес реестра фиксируется в `release.env`, включая откат. Старые общие GitHub
`REGISTRY*` больше не используются новым workflow; удалить после проверки новых настроек.
Опциональные `DOCKERHUB_USERNAME`/`DOCKERHUB_TOKEN` и переменные базовых образов сохраняются.
`POSTGRES_IMAGE` больше не используется серверным CI.
**Подключения БД, токены ботов и DNS не добавлять в GitHub secrets:** они остаются в SOPS.

CI проверяет PR и push в `dev`/`main`, публикует четыре образа `api/bot/worker/caddy` с тегом полного
SHA. Push в `dev` вызывает staging deploy после всех проверок и образов, когда
`STAGE_DEPLOY_ENABLED=true`. До первого переноса оставить `false`: stage-образы собираются,
но сервер не меняется автоматически. Push/merge в `main` автоматически запускает prod после успешного CI и публикации четырёх образов.
Создание/публикация ветки `dev` — вместе с согласованным коммитом/пушем.

Повтор prod/откат: Actions → **Deploy** → **Run workflow** → branch **main**, environment **prod**, action
**deploy**, ref — полный SHA успешного push CI `main` или пусто (HEAD выбранной ветки).
Workflow проверяет SHA из нужной ветки и успешные `проверки CI` + четыре image jobs. Старые SHA
с контейнерной инфраструктурой БД выпускать нельзя. PR CI без публикации образов недостаточно.
Для ручного stage выбирают branch **dev** и environment **staging**. Rollback работает на тех же
ветках, использует `previous` и не запускает миграции; границу переноса БД он не пересекает.

## Подключения и сертификаты

Локальный `.env` хранит `STAGE_POSTGRESQL_HOST/PORT/USER/PASSWORD/DBNAME` и `PROD_*`
(приоритет), либо полные `STAGE_DATABASE_URL`/`PROD_DATABASE_URL`,
`STAGE_REDIS_HOST/PORT/USERNAME/PASSWORD` и аналогичные `PROD_*`. Готовые
`STAGE_VALKEY_URL`/`PROD_VALKEY_URL` также поддерживаются. Для TLS Redis добавить
`STAGE_REDIS_TLS=true`/`PROD_REDIS_TLS=true`; по данным заказчика сейчас TLS Redis отключён.
Логин/пароль кодируются как отдельные URI-компоненты; вручную собирать URL не нужно.

`node infra/deploy/managed-env.mjs staging .env` (или `prod`) печатает только имена ключей,
адреса и режим TLS. `--dotenv` выдаёт **секретные** значения только для pipe в защищённый
процесс подготовки SOPS; не сохранять их в обычный файл, не вставлять в чат и не включать `set -x`.
Скрипт не меняет `.env` и сам не записывает/не объединяет файл SOPS.

Канонические ключи в `infra/secrets/<env>.env`: `DATABASE_URL`, `VALKEY_URL`, `BOT_TOKEN`,
`TIMEWEB_DNS_TOKEN`. Локальные aliases `BOT_TOKEN_STAGE`/`BOT_TOKEN_PROD` и
`KORZINA_TIMEWEB_DNS_TOKEN` преобразует помощник. Остальные секреты S3/ЮKassa/relay/admin сохраняются.
Stage SOPS уже обновлён и round-trip проверен без plaintext-файлов/копирования age-ключа.
Новый бот — `@korzina_market_test_bot`: admin и права канала подтверждены getChatMember.
Prod SOPS создан и round-trip проверен; токены getMe подтверждены: stage @korzina_market_test_bot, prod @korzina_market_bot (в запросе была опечатка maket). Работающий runtime пока не менялся.

PostgreSQL требует TLS с CA и **проверкой имени**, `sslmode=verify-full`. Проверенные DNS-имена:

- stage `24156135dee29739dcebccd4.twc1.net` → `176.57.214.76`;
- prod `8502f571bae58d9e0c256c7c.twc1.net` → `94.198.216.96`.

Эти имена получены из SAN сертификатов серверов и сверены через DNS. Подключение по IP с
verify-full не проходит проверку имени. Помощник заменяет IP на нужное DNS-имя и устанавливает
`sslrootcert=/run/certs/stage_ca_postgres.crt` или `/run/certs/prod_ca_postgres.crt`.
Предоставленные **публичные CA** лежат в `certs/`, входят в bundle и монтируются read-only.
Приватные ключи туда не добавлять. При замене кластера обновить mapping, CA и проверить подключение.

`APP_DOMAIN`: stage `staging.korzina-market.ru`, prod `korzina-market.ru`. Старые stage сайты
seller-watcher временно сохранены как дополнительные адреса Caddy для старых кнопок и вебхуков.
ЮKassa и переход на другой Telegram-прокси отложены заказчиком; рабочий старый relay пока сохранён.
Токен Timeweb должен иметь DNS-доступ и к старой stage зоне до удаления её aliases.
Чтение DNS-записей обеих зон новым токеном проверено (HTTP 200); запись ACME TXT и выпуск
сертификатов новым runtime пока не проверялись.

## Проверки подключения

Prod с локальной машины: PostgreSQL **18.6**, CA/имя/TLS проверены, `CREATE` доступен,
`unaccent`/`pg_trgm` доступны. БД пустая (публичных таблиц 0). Redis по prod IP: `PING`, `INFO`,
`DBSIZE` успешны; `redis_version=7.2.4`, ключей 0, TLS отключён. Сервер отвечает Redis-совместимым
протоколом; отдельной проверкой INFO подтверждены server_name=valkey и valkey_version=9.1.0.

Stage: после повторного применения привилегий поддержкой 03.10.2026 PostgreSQL **18.6**
подключается **локально и с stage VPS**, CA/имя/TLS проверены, права CREATE на БД и public
разрешены. Публичных таблиц 0; `unaccent`, `pg_trgm`, `vector` (0.8.6) доступны.
Прежняя ошибка **42501 устранена**; объекты/расширения ещё не создавались.
Redis первоначально возвращал WRONGPASS: пароль с `##` был
без кавычек и обрезался dotenv-парсером. Локальная запись заключена в одинарные кавычки;
повторные `PING`/`INFO`/`DBSIZE` успешны, `redis_version=7.2.4`, ключей 0. Пароль PostgreSQL
из отдельных полей также заключён в кавычки; round-trip пароля и имени БД проверен.
После исправления разбора credentials и замены stage CA ошибка 42501 ещё сохранялась;
позже поддержка повторно применила права и подключение прошло.
Секреты не выводились.
Со stage VPS подтверждены Redis PING и успешный PG TLS/CREATE. С prod VPS через SSH forwarding PG/TLS и Valkey подтверждены.
LISTEN/NOTIFY, миграции pg-boss, права Redis на команды приложения и перенос данных
пока **не проверены**. Локальный preflight не считается проверкой развёртывания.

`node dist/service-check.js` в api-образе сначала делает getMe через relay и проверяет username стенда, затем read-only проверку PG версии/TLS/CREATE/расширений
и `PING`/`INFO` Redis. Stage дополнительно требует непустой восстановленный каталог.
Deploy перед миграциями сравнивает URL источников данных с окружениями существующих
`api-1/api-2/worker/bot`: смена БД останавливает выпуск до изменений. Значения секретов в лог
не попадают. Это не проверяет готовность резервных копий провайдера.

## Первый перенос stage: окно обслуживания

Не заменять действующий stage пустой БД. В PostgreSQL находятся каталог, пользователи,
подписки/платежи/согласия и pg-boss/outbox. В Redis — сессии/кэш/лимиты/версии/блокировки.
Все четыре писателя должны быть остановлены перед финальной копией.

1. Stage credentials/TLS/CREATE проверены локально и с VPS. После переноса сети повторить
   проверку новых адресов. Настроить
   allowlist Timeweb для IP нужного VPS; stage/prod не должны писать в чужое окружение.
2. Подготовить зашифрованный stage SOPS с новыми каноническими ключами и public CA bundle.
   Постоянная политика provider backups/PITR и плановые дампы **отложены заказчиком**
   03.10.2026; при переносе сохранить финальный дамп из следующего шага. Отложенный пункт
   не считается выполненным и остаётся задачей перед запуском пилота.
3. Сохранить SHA текущего релиза. Остановить `api-1 api-2 worker bot` через **старый** deploy.sh;
   закрыть Mini App на время обслуживания. Старый PostgreSQL оставить работающим для дампа.
4. Сделать финальный `pg_dump -Fc --no-owner --no-acl` старой БД, включая `public` и `pgboss`;
   держать дамп в защищённом временном каталоге/зашифрованном хранилище. Использовать клиент PG18.
   Восстановить `pg_restore --no-owner --no-acl --exit-on-error` в выделенную пустую stage managed-БД.
   Не выполнять `--clean`, не импортировать в prod. Перед восстановлением убедиться, что цель пустая.
5. Сверить число строк во **всех** таблицах public/pgboss и историю миграций, отдельно каталог,
   пользователей, платежи, подписки, consent, outbox/очереди. Сверить роли/расширения.
6. Перенести Redis после остановки писателей с сохранением ключей и TTL, если ACL провайдера
   разрешает DUMP/RESTORE/SCAN; проверить количество ключей и TTL важных сессий/версий/лимитов.
   Метод экспорта/импорта и права Timeweb ещё не проверены. Не делать FLUSHALL/FLUSHDB.
7. После успешной сверки удалить только остановленные **контейнеры приложения**
   `api-1 api-2 worker bot` (`compose rm` без `-v`), чтобы preflight не обнаруживал старые URL.
   Не удалять контейнеры/тома старой БД. Запустить согласованный новый stage релиз;
   preflight не даст мигрировать в пустой stage каталог. Не запускать старых писателей параллельно.
8. Проверить health нового HTTPS, Mini App/initData нового бота, каталог/права, корзину WB,
   обработку очередей и канал; оплату/вебхуки — отдельным поручением после настройки ЮKassa.
9. В первый перенос `previous` может указывать на контейнерную БД: такой rollback **блокируется**.
   Для отката к старой БД нужна отдельная согласованная остановка и обратный перенос новых данных.
   Для обычного отката приложения подготовить второй релиз с той же managed-конфигурацией.
10. Старые БД/тома и WAL-G таймеры удалять/отключать только после приёмки переноса и проверки
    восстановления managed-бэкапа. До этого нельзя `down -v` или `--remove-orphans`.
11. После приёмки включить GitHub variable `STAGE_DEPLOY_ENABLED=true`.

Prod запущен на managed-кластере; первый выпуск и последующий перенос каталога подтверждены.
Каталог перенесён отдельной операцией; автоматического копирования stage пользователей,
боевых платежей и очередей в prod нет.

## Мониторинг и резервные копии

Мониторинг также не создаёт БД-контейнеров. `PG_EXPORTER_URL` — отдельная роль pg_monitor с
URL managed PostgreSQL/TLS и путём CA `/run/certs/...`; `VALKEY_URL` включает Redis ACL-учётку.
Для GlitchTip нужны **отдельная БД** `GLITCHTIP_DATABASE_URL` и отдельное пространство Redis
`GLITCHTIP_VALKEY_URL` (например, DB1, если разрешён SELECT). Не использовать БД приложения для
миграций GlitchTip. Дополнительную БД может ограничивать тариф Timeweb; создание не выполнялось.
Пустые GlitchTip/экспортер URL нужно заполнить перед запуском соответствующих компонентов.

Правила WAL-G перенесены в `prometheus/legacy/` и не загружаются активным Prometheus: managed
клиент не видит файлов архивации на сервере провайдера. Архивные локальные проверки сохранены.
`infra/backup/install.sh` теперь требует явный `--legacy-container`; на новом VPS его не запускать.
04.10.2026 по поручению владельца исторический stage WAL/base/dump архив перенесён в новые
бакеты и проверен по SHA-256 (9157 WAL/base объектов + 20 файлов дампов). Старые контейнеры
PostgreSQL/Valkey удалены без томов; старые timers/service замаскированы. Восстановительный
образ сохранён в новом stage registry, старые WAL-G credentials убраны из app SOPS.

На обоих VPS установлены ежедневные зашифрованные дампы **действующих managed БД**:
`stage-korzina-pg-dumps/managed/stage/` и `prod-korzina-pg-dumps/managed/prod/`.
Оба последних дампа скачаны, расшифрованы отдельными off-host ключами и восстановлены
в изолированных локальных тестовых БД: 45 таблиц, весь каталог на месте. Config/units,
ключи, ручной запуск и ограничения: [managed backup](../backup/managed/README.md).

Timeweb API подтвердил ежедневные физические автобэкапы с одной хранимой копией;
после переноса созданы новые физические копии stage/prod (105913365/105913369, done).
Это не подтверждает PITR 7–14 дней: snapshot восстанавливает точку создания копии.
Provider restore test, срок хранения, уведомления и второй провайдер остаются открытыми.

Источники: [PostgreSQL verify-full](https://www.postgresql.org/docs/current/libpq-ssl.html),
[подключение Timeweb PostgreSQL](https://timeweb.cloud/docs/dbaas/postgresql/connect-to-database),
[GlitchTip](https://glitchtip.com/documentation/install/),
[GitHub Environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments).

## Схема ресурсов и новые хранилища

На исходной схеме два блока ресурсов stage/prod, registry stage-korzina-registry и
prod-korzina-registry по 5 ГБ, бакеты stage/prod-korzina-photos/pg-wal/pg-dumps по 10 ГБ.
По последующему уточнению оба VPS в Notification Bot Net, все четыре managed-БД —
в Intelligent Amalthea; отдельная сетевая изоляция окружений ещё не настроена.
Заказчик сообщил, что **все бакеты переведены в приватные**; photo ACL и подписанный доступ
проверены, загрузка/чтение новых дампов также успешны. Код читает фото через S3 auth/imgproxy.
Для managed-БД собственные
WAL-бакеты предназначены для исторического WAL-G: stage содержит перенесённый архив,
prod пока пуст, поскольку исторического prod-архива не было. Внешнюю архивацию живого WAL
managed БД и PITR нужно согласовать с Timeweb; клиентские роли не имеют replication/SET
archive_command. Расписание логических дампов/их тестовое восстановление выполнены 04.10.
VPS → PG/Valkey желательно через частную сеть после настройки адресов/TLS; публичные
подключения сейчас проверены. Публичный доступ ограничить нужными IP. До проверки
частного соединения публичный доступ не выключать. Redis TLS пока отключён.

Ресурсы по схеме: stage VPS 2CPU/2ГБ/40ГБ, PG 1CPU/2ГБ/20ГБ, Valkey 1CPU/2ГБ/10ГБ;
prod VPS 4CPU/16ГБ/50ГБ, PG 4CPU/8ГБ/80ГБ, Valkey 2CPU/8ГБ/20ГБ.
Из-за диска prod 50ГБ IMGCACHE_MAX_SIZE уменьшен с 40g до 10g в подготовленном конфиге;
лимит применён в первом prod-выпуске. Остальные бюджеты/лимиты приложений не менялись.

Два registry выбраны заказчиком; маршрутизация CI опубликована в dev, URL/credentials проверены.
Первоначально авторизация обоих реестров подтверждена HTTP200 без push; затем оба CI
опубликовали по четыре образа, stage/prod Deploy подтвердили pull из своих новых registry. Фото-bucket/ключи S3 stage пока прежние. Новые фотобакеты
нельзя подставлять до копирования старых objects с сохранением ключей images/uploads/avatars
и проверки размеров/хешей. Старые бакеты/реестр не удалялись.

В обоих PG проверена доступность pgvector **0.8.6** в pg_available_extensions;
CREATE EXTENSION/индексы этапа 8 не запускались. После замены stage CA и повторного применения
привилегий поддержкой stage подключается локально/с VPS.

## Первоначальная проверка до переноса (исторический срез)

Первоначально успешны 11 тестов deploy/CI/нормализации и 5 API-тестов защиты источников данных,
repo lint/typecheck, сборка API с preflight, actionlint/shellcheck и тесты правил Prometheus.
Compose stage/prod и мониторинга проверен без постоянных сервисов/томов БД; release bundle
с CA и зашифрованными stage secrets проверен. Caddy-конфигурация разобрана с модулем Timeweb
без применения к работающему серверу. Точные секретные значения в отчёты не выводились.

На момент этой первоначальной проверки workflow ещё не публиковались, перенос/HTTPS не выполнялись.
Этот срез подготовки заменён фактическим результатом ниже: stage и первый prod уже выпущены.
После добавления двух реестров успешны **14** инфраструктурных тестов, включая закрепление
registry в bundle и выбор реестра при откате. Повторно успешны actionlint/shellcheck/SOPS check;
реальный stage bundle/Compose проверен с новым registry и актуальными секретами без plaintext-файлов.

## Пошаговый переезд: действия владельца

### Исходное состояние после скриншотов владельца (до переноса)

Оба VPS находятся в **Notification Bot Net** (для VPS показана Москва MSK-1), все четыре
managed PostgreSQL/Valkey — в **Intelligent Amalthea**. Это две сети, общие для окружений
и других проектов; предыдущую визуальную группировку stage/prod на схеме нельзя считать
подтверждением сетевой изоляции. Межсетевые маршруты не проверены, текущие подключения
используют публичные endpoints.

По иконкам из [документации Timeweb](https://timeweb.cloud/docs/vpc/managing-bgp-networks)
Notification Bot Net **похожа на BGP**, Intelligent Amalthea **похожа на OVN**. Это вывод
по скриншотам, не результат API-проверки. Документация OVN запрещает перенос облачных
сервисов OVN → BGP, поэтому перенос БД сначала уточнить у поддержки; новые сети создаются
только BGP. [Ограничение Timeweb](https://timeweb.cloud/docs/vpc/managing-ovn-networks).

Рекомендация для Корзины — две отдельные сети, каждая объединяет свой VPS/PG/Valkey.
Технически можно работать по публичным адресам или с общей сетью и точными ACL/файрволами,
но отдельные сети упрощают изоляцию stage/prod и чужих проектов. Отдельную сеть на каждую
БД в текущем масштабе не предлагаем. Факт создания/переноса пока не подтверждён.

GitHub variables повторно проверены: host/port/user/KNOWN_HOSTS обоих окружений,
STAGE_REGISTRY/PROD_REGISTRY и STAGE_DEPLOY_ENABLED=false корректны. Публичные ключи
соответствуют наблюдаемым SSH-ключам; независимую сверку prod через консоль здесь не выполняли.
**Все шесть новых secrets присутствуют:** STAGE_DEPLOY_SSH_KEY, PROD_DEPLOY_SSH_KEY,
STAGE_REGISTRY_USERNAME, STAGE_REGISTRY_TOKEN, PROD_REGISTRY_USERNAME, PROD_REGISTRY_TOKEN.
Содержимое secrets не читалось; позднее первый stage и prod Deploy подтвердили авторизацию из Actions. Вход на prod как deploy
локальным ~/.ssh/korzina_ci_prod подтверждён без пароля с проверкой host key. Публичный CI-ключ
совпадает с authorized_keys; каталог .ssh — 700, файл — 600, владелец deploy:deploy.
Host key prod совпадает с PROD_DEPLOY_SSH_KNOWN_HOSTS. По «давай попробуем» выполнен bootstrap
prod: Docker29.8.2/Compose5.6.0/SOPS3.13.3/age1.2.1, swap/UFW/SSH hardening, deploy в docker,
отдельный age и базовый зашифрованный prod SOPS. CI-ключ сохранён. Round-trip, Compose config
и Docker registry login успешны; credentials registry для проверки были только в tmpfs и удалены.
Через SSH forwarding с prod подтверждены PG18.6/CA/hostname/TLS/CREATE и Valkey9.1.0 без writes;
это проверка сетевого маршрута локальными драйверами, не preflight в application-container.
На момент bootstrap приложения/миграции/release ещё не запускались; последующие stage/prod
выпуски из Actions и managed preflight подтверждены в последнем разделе.

На этом исходном шаге планировались перенос stage и публикация workflow; теперь они выполнены. Для сети
сначала уточнить тип/зону managed-кластеров и возможность переноса у поддержки; VPS stage
переносить после подготовки БД/подключений и согласования окна, чтобы не перезагружать
работающий stage раньше времени. До prod release нужны копия age в менеджере паролей,
prod S3/мониторинг/каталог и успешный CI образов. ЮKassa остаётся отложенной.
Владелец сообщил, что написал в поддержку; ответ ещё ожидается.

Текст владельцу для поддержки (самостоятельно не отправлялся):

> У проекта Корзина stage VPS 5.42.107.126 и prod VPS 195.58.34.191 находятся в Notification
> Bot Net; PostgreSQL 176.57.214.76/94.198.216.96 и Valkey 185.233.187.100/147.45.109.56 —
> в Intelligent Amalthea. Хотим отдельные приватные сети BGP korzina-stage (10.70.10.0/24)
> и korzina-prod (10.70.20.0/24), по VPS/PG/Valkey одного окружения в каждой. Подтвердите
> тип и зоны текущих сетей/сервисов, возможность переноса managed-кластеров без пересоздания
> и изменения публичных IP, порядок назначения private IP. Если Intelligent Amalthea — OVN,
> какой поддерживаемый способ перехода в BGP? Работы с перезагрузкой stage просим выполнять
> после отдельного согласования окна.

### 1. Уточнить размещение и создать отдельные сети

VPS: **Облачные серверы → сервер → Сеть**; PostgreSQL/Valkey: **Базы данных → кластер → Сеть**.
Посмотреть регион и **зону доступности** каждого из шести сервисов. Тип текущей сети смотреть
в **Сети → Приватные сети → нужная сеть**. На предоставленном скриншоте текущая сеть — Москва,
MSK-1; это не подтверждает размещение остальных сервисов. DNS API token не даёт читать серверы
(403), поэтому их зоны через API здесь не установлены.

Предложенные адреса, ещё не созданные:

| Сеть | Диапазон | Какие ресурсы включить |
|---|---|---|
| `korzina-stage` | `10.70.10.0/24` | VPS 5.42.107.126, PG 176.57.214.76, Valkey 185.233.187.100 |
| `korzina-prod` | `10.70.20.0/24` | VPS 195.58.34.191, PG 94.198.216.96, Valkey 147.45.109.56 |

**Сети → Приватные сети → Создать/Добавить**: выбрать ту же зону размещения сервисов,
указать имя/диапазон из таблицы, создать сеть. Новые сети Timeweb — BGP. Если сервисы одного
окружения находятся в разных зонах, сначала согласовать размещение: перенос в другую зону
может потребовать смены публичного IP. Учитывать занятые диапазоны/VPN; предложенные подсети
ещё не проверены на конфликты в аккаунте. [Создание сети](https://timeweb.cloud/docs/vpc/managing-bgp-networks/creating-bgp-networks).

После уточнения ограничений managed-БД в показанной форме выбрать **Перенести в другую сеть → нужная новая сеть**, затем выполнить
перенос **в согласованное окно обслуживания**. Stage VPS перезагрузится; до этого остановка
работающего stage здесь не выполнялась. Остальные ресурсы другого проекта оставить в прежних
сетях. Registry и S3 не требуют помещения в VPC — для них отдельные credentials/бакеты.

Для BGP → BGP: **карточка сервиса → Сеть → Приватная сеть → Настроить → новая сеть → Перенести**.
После переноса нужны фактические private IP: VPS может потребовать настройки интерфейса, а
для managed-БД документация направляет в поддержку. Если текущая сеть OVN, сначала уточнить
с поддержкой путь переноса managed-БД: инструкции BGP/OVN различаются; нельзя применять
операцию исключения VPS к БД. [Перенос между сетями](https://timeweb.cloud/docs/vpc/managing-bgp-networks/moving-services-between-bgp),
[особенности OVN](https://timeweb.cloud/docs/vpc/managing-ovn-networks).

Сохранить private IP всех шести сервисов. После получения адресов агент адаптирует разрешение
сертификатных DNS-имён PostgreSQL на private IP, Valkey URL и защиты окружений: текущие guards
пока знают прежние публичные endpoints. Проверить TLS и команды приложения с соответствующего
VPS, затем ограничить публичный доступ к БД. VPS сохраняет публичный HTTPS/SSH и исходящий
доступ к registry/S3/WB/relay; сети stage/prod с чужими проектами не объединять.

### 2. Получить SSH KNOWN_HOSTS

Это **публичный host key сервера**, не приватный ключ CI и не файл authorized_keys.
В панели Timeweb открыть VPS → **Консоль**. В консоли stage выполнить:

```sh
awk '{print "5.42.107.126", $1, $2}' /etc/ssh/ssh_host_ed25519_key.pub
```

В консоли prod:

```sh
awk '{print "195.58.34.191", $1, $2}' /etc/ssh/ssh_host_ed25519_key.pub
```

Каждая команда выдаёт одну полную строку `IP ssh-ed25519 AAAA…`. Копировать её целиком.
Это открытая часть ключа, её можно хранить в GitHub **Variables**. Приватный файл без `.pub`
для этой операции не нужен. При SSH порте, отличном от 22, первый столбец — `[IP]:порт`.

Stage ключ уже совпал с ранее доверенным локальным known_hosts:

```text
5.42.107.126 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFt89WRoz5MTVsLKnEIUuPcsoe/83ktOz4E560ufPXua
```

Prod ключ получен по сети, **ещё не сверён через консоль Timeweb**:

```text
195.58.34.191 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOsg5KFYQG4VMyxSuVcLFD8Ho6bad3d99Lrr16fVTYb8
```

Для prod взять результат из консоли или сначала подтвердить совпадение с этой строкой.
`ssh-keyscan` сам по себе не подтверждает принадлежность ключа серверу.
[OpenSSH](https://man.openbsd.org/ssh-keyscan.1).

### 3. Заполнить GitHub Variables и Secrets

Открыть [репозиторий → Actions variables](https://github.com/noobmaster-ru/tema/settings/variables/actions):
**Settings → Secrets and variables → Actions → Variables → New repository variable**.
Вставить Name/Value из таблицы «Настройки GitHub», нажать **Add variable**; существующие
редактировать кнопкой карандаша. SSH host/port/user обоих окружений уже найдены при чтении GitHub.

Точные значения новых registry variables (namespace `/korzina` выбран для четырёх образов):

```text
STAGE_REGISTRY=stage-korzina-registry.registry.twcstorage.ru/korzina
PROD_REGISTRY=prod-korzina-registry.registry.twcstorage.ru/korzina
STAGE_DEPLOY_ENABLED=false
```

В Variables добавить `STAGE_DEPLOY_SSH_KNOWN_HOSTS` / `PROD_DEPLOY_SSH_KNOWN_HOSTS` из предыдущего
шага. `*_DEPLOY_DIR` необязательны, значения по умолчанию в таблице правильные.

Перейти на вкладку **Secrets → New repository secret**:

| Name | Value |
|---|---|
| `STAGE_DEPLOY_SSH_KEY` | полный приватный CI-ключ stage, обычно `~/.ssh/tema_ci_staging` |
| `PROD_DEPLOY_SSH_KEY` | отдельный полный приватный CI-ключ prod |
| `STAGE_REGISTRY_USERNAME` | значение из локального `.env` |
| `STAGE_REGISTRY_TOKEN` | значение из локального `.env` |
| `PROD_REGISTRY_USERNAME` | значение из локального `.env` |
| `PROD_REGISTRY_TOKEN` | значение из локального `.env` |

Приватный SSH-ключ вставлять целиком, включая BEGIN/END. Secrets нельзя прочитать обратно;
старый `DEPLOY_SSH_KEY` можно заменить новым именем через создание secret из локального ключа.
Вставляя значения из `.env`, копировать содержимое без окружающих dotenv-кавычек. Подключения
БД, BOT_TOKEN, DNS/S3/ЮKassa остаются в SOPS. Registry токен в Docker используется как password;
на сервере alias превращается в канонический `REGISTRY_PASSWORD`.
[GitHub Secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).

### 4. Подготовить prod-сервер и SOPS

SSH-доступ, Docker/Compose/SOPS/age и пользователь deploy проверены, bootstrap выполнен.
До первого prod deployment требуется завершить S3/каталог/мониторинг и CI. Скрипт подготовки —
`infra/deploy/prepare-server.sh prod`; он меняет конфигурацию хоста и перезапускает Docker,
поэтому запускается один раз на нужном **prod** VPS, после проверки его текущего состояния.
Подготовку живого stage повторно не запускать.

prepare-server.sh сохраняет существующий CI-ключ: authorized_keys deploy/root объединяются
атомарно с удалением дублей строк, проверкой ключей и правами 600. Невалидный/пустой результат
не заменяет старый файл. Проверено семью тестами; все 22 infra теста успешны. Повторный вход
CI-ключом после реального bootstrap подтверждён. Подготовку хоста повторно не запускать.

Если prod CI-ключ ещё не создан, на Mac:

```sh
ssh-keygen -t ed25519 -C korzina-ci-prod -f ~/.ssh/korzina_ci_prod -N ''
```

Использовать новое свободное имя файла; существующий ключ не перезаписывать.
Публичную часть `.pub` добавить отдельной строкой в `/home/deploy/.ssh/authorized_keys` на
prod после создания пользователя (каталог 700, файл 600, владелец deploy). Приватная часть
идёт только в `PROD_DEPLOY_SSH_KEY` и менеджер паролей.

Публичный age-получатель после подготовки: `age-keygen -y /etc/tema/age.key` от deploy.
Его передать агенту для `.sops.yaml`/`infra/secrets/prod.env`; приватный age-ключ сохранить
в менеджере паролей, в чат/репозиторий не передавать. Stage SOPS уже содержит новые managed URL,
бота/DNS и stage registry, round-trip проверен. Prod SOPS создан зашифрованным и проверен
на prod (11 keys); собственные IMGPROXY_KEY/SALT и ADMIN_TOTP_KEY сгенерированы заново.
S3/мониторинг и отложенная ЮKassa в prod SOPS пока не настроены. Private age key на prod,
его копия в менеджере паролей ещё не подтверждена. Из веб-консоли root владелец может открыть
`/etc/tema/age.key` и сохранить содержимое в менеджере паролей; в чат/репозиторий не копировать.

### 5. Перенести данные и опубликовать workflow

Ветка dev опубликована 03.10.2026 вместе с новым workflow. Владелец уже слил PR #9 в main144425d, первый prod CI/автодеплой37135907901 успешен. CI main автоматически выпускает prod после всех проверок и образов;
Первый bootstrap использовал STAGE_DEPLOY_ENABLED=false и manual Deploy после переноса.
Теперь STAGE_DEPLOY_ENABLED=true, следующие push dev автоматически выкатываются после CI/образов.

Перенос каталогов/public/pgboss/Redis выполняется по разделу «Первый перенос stage», с остановкой
писателей и сохранением старых томов. Регулярные бэкапы отложены заказчиком; финальный дамп
переноса сохраняется. Новые фотобакеты требуют копирования всех старых objects с сохранением
`images/`, `uploads/`, `avatars/` и проверки результата до изменения S3_BUCKET/credentials.
Принадлежность prod-каталога и пользователей задаётся отдельно; stage-платежи в prod не копировать
автоматически. Фотобакеты всё ещё не переключены.

### 6. Первый stage и автоматический prod

После подтверждённого восстановления stage: **GitHub → Actions → Deploy → Run workflow**:
branch **dev**, environment **staging**, action **deploy**, ref — полный SHA зелёного push CI
(или пусто для HEAD dev). Проверить новый HTTPS, Mini App, бота/канал, каталог, доступы, очередь
и WB; затем поставить `STAGE_DEPLOY_ENABLED=true`.

После merge в main успешный CI автоматически запустит prod. В первом выпуске миграции и
штатный seed создают базовый тариф/настройки/FAQ/категории; пользователи/платежи/товары stage
не копируются в prod. Для повтора/отката доступна форма Run workflow: branch main, prod.
ЮKassa и новый Telegram-прокси остаются отложенными; старые stage aliases и рабочий relay сохраняются
до отдельного перехода. Stage переезд технически проверен; приёмка владельцем и первый prod выпуск остаются открытыми.

## Уточнение выпуска и ботов, 03.10.2026

Заказчик выбрал автоматический prod после merge в main и успешного CI. Dev автоматически
выкатывается на stage после первого переноса с STAGE_DEPLOY_ENABLED=true. Ручной workflow
остаётся для повторов и отката. Проверенный prod username — @korzina_market_bot, stage —
@korzina_market_test_bot. Preflight останавливает выпуск с токеном другого/старого бота.

## Выкатка dev и перенос stage — фактический результат 03.10.2026

Первый CI [37130381880](https://github.com/noobmaster-ru/tema/actions/runs/37130381880) и Deploy
[37131433921](https://github.com/noobmaster-ru/tema/actions/runs/37131433921) для `adb9717` успешны.
После остановки четырёх писателей весь public/pgboss (45 таблиц) восстановлен одной транзакцией;
row counts, MD5 полного содержимого и sequences совпали на момент восстановления.
7973 товара, 132 поставщика, 26607 ready-связей фото, 5 пользователей, платежи/согласия/очереди
сохранены. Valkey: все 27 ключей, значения и абсолютные сроки действия совпали, expired=0.
Финальные копии зашифрованы на stage в `/opt/tema/staging/migration-20261003/`:
`postgres.final.dump.age`, `valkey.final.jsonl.age`; source-metadata.json содержит counts/digests.
Старые PG/Valkey контейнеры/тома сохранены до отдельной приёмки и больше не используются приложением.

Затем CI [37133648482](https://github.com/noobmaster-ru/tema/actions/runs/37133648482) и Deploy
[37134320534](https://github.com/noobmaster-ru/tema/actions/runs/37134320534) для `61ed865` успешны.
Семь app-сервисов healthy на managed stage и новом registry; read-only preflight подтвердил
PG18/TLS/CREATE, Valkey9.1.0 и правильного @korzina_market_test_bot. Runtime TLS reload заменён
собранным образом. Новый app/landing/admin HTTPS200; сертификат app доверенный Let's Encrypt.
Caddy после подтверждённых secondary ACME NXDOMAIN/staleTXT использует delay12m, dns_ttl5m,
timeout20m. Значение параметров — [документация Caddy](https://caddyserver.com/docs/caddyfile/directives/tls#issuers).

На **новом app.staging.korzina-market.ru** проверены: новый HMAC bootstrap200/старый401,
текстовый поиск/детали/AVIF/WebP200, inactive fixture → suppliers402. WB артикул ready/30
кандидатов за872мс, общая корзина ready/30позиций за6541мс; это повторный прогон с кэшем,
не нагрузочная проверка или оценка качества аналогов. Временные auth/search sessions удалены.
Menu button нового бота ведёт на новый app-домен, старые stage aliases пока работают.
STAGE_DEPLOY_ENABLED=true установлен; приёмка владельцем в Telegram остаётся открытой.

С prod VPS relay getMe200 / @korzina_market_bot после изменения allowlist владельцем.
Первый prod CI/автодеплой37135907901 для main144425d успешен. Миграции и seed создали
plans1/settings1/FAQ8/categories19; семь app-сервисов healthy, prod getMe/preflight успешны.
Menu button ведёт на https://app.korzina-market.ru/?v=144425d6749f. Prod app/root/admin получили
доверенные ACME-сертификаты16:33UTC; внешние Mini App/health/admin/offer/privacy200.
Stage внешние /offer и /privacy на новом домене также200. Legal links Mini App вычисляют лендинг из своего app-host,
worker использует APP_DOMAIN своего окружения; отдельного перенаправления stage → prod нет.
Срез первого выпуска: S3/каталог были пустыми и подключены отдельно следующим шагом.
Мониторинг, резервная копия age, приватные сети, регулярные бэкапы/PITR,
ЮKassa и замена Telegram-прокси не закрыты этим выпуском.

## S3 и каталог prod — 03.10.2026

Заказчик самостоятельно перенёс фотографии. Приложение использует приватные бакеты:

| Окружение | S3_BUCKET | IMG_SOURCE_PREFIX |
|---|---|---|
| stage | `stage-korzina-photos` | `s3://stage-korzina-photos/` |
| prod | `prod-korzina-photos` | `s3://prod-korzina-photos/` |

`S3_UPLOAD_ORIGIN` и `S3_UPLOAD_HOST` также указывают на соответствующий новый бакет.
API/worker используют `S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY`, imgproxy —
`IMGPROXY_S3_ACCESS_KEY_ID/IMGPROXY_S3_SECRET_ACCESS_KEY`; все четыре ключа находятся в SOPS.
Фото Mini App идут через подписанный `/img`, публичный доступ к оригиналам не нужен.
ACL обоих новых бакетов прочитан: публичных grants нет. В каждом было 43209 объектов;
все 42483 файла, на которые ссылается каталог (готовые фото и исходные uploads), совпали
с прежним stage S3 по размеру и ETag/MD5, отсутствующих и конфликтующих файлов 0.
Повторной загрузки или удаления фотографий не выполняли. Lifecycle/CORS новых бакетов
этой проверкой не подтверждены; статус старых бакетов из README к ним не относится.
Выданная учётная запись Timeweb S3 сейчас общая для новых бакетов; имена разделены,
отдельные ограничения прав stage/prod/read-only imgproxy не проверены.

Причина пустого prod: первоначальный seed не содержит товаров/поставщиков, а S3-ключи
prod отсутствовали. В новый prod перенесены только семь таблиц каталога:
44 категории (13 корней/31 подкатегория),15 плиток,132 поставщика,132 связи категорий
поставщиков,203 контакта,7973 товара,26607 связей фото. UUID существующих prod категорий
и плиток сохранены, остальные FK переназначены. Generated FTS/supplier_tsv пересобраны
штатными триггерами. `catalog_version` prod увеличилась2→3; stage после переключения
S3 увеличена отдельно, без FLUSHDB, чтобы старые URL не оставались в кэше каталога.

Операция сделана через [catalog-bootstrap.mjs](catalog-bootstrap.mjs), без восстановления
полной stage БД. Модуль экспортирует/импортирует только разрешённые таблицы; импорт
запрещён при уже существующих prod товарах/поставщиках/контактах/фото и при неоднозначных
или собственных prod категориях/плитках. Перед записью — dry run, при записи — блокировка
таблиц и единая транзакция с включёнными FK/CHECK/триггерами. После записи сверены все
каталожные поля и содержимое25 остальных public-таблиц, настройки prod сохранены.
Два существующих пользователя prod сохранены; stage пользователи/оплаты/согласия/очереди
не переносились. Операция записана в prod audit_log как `catalog_bootstrap`.

Снимки исходного/предыдущего каталога зашифрованы prod age и сохранены на VPS в
`/opt/tema/prod/catalog-bootstrap-20261003/{source-catalog,catalog-before}.json.age`.
Старый public config/зашифрованный SOPS обоих стендов сохранён в
`/opt/tema/<env>/s3-switch-20261003/`. Age private не переносился с VPS.

Новые S3-настройки применены к уже проверенным образам текущих релизов через штатный
deploy.sh с последовательным перезапуском API: prod144425d,stage1d6c256.
Образы/схема БД не менялись; семь app-сервисов обоих стендов healthy.
HTTP-проверка prod: bootstrap200/13корней/31подкатегория/15плиток, категория/подкатегория,
список товаров и текстовый поиск200;8товаров × WebP/AVIF (16картинок) и аватар поставщика200.
На stage тот же набор HTTP-проверок прошёл после переключения; версия33541→33542.
Диагностическая сессия удалена. Приёмка владельцем в Telegram остаётся открытой.

Для дальнейшего наполнения использовать штатный импорт партии/админку своего окружения;
bootstrap повторно на непустой prod не запускать. В новых манифестах должен быть бакет
целевого окружения: исторический `tema-staging-images` автоматически не подменяется.
При смене бакета сначала сверять все ключи/размеры/хеши, затем обновлять SOPS/config и
версию каталога; старое хранилище сохранять до приёмки.
