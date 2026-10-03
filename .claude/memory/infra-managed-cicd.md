# Managed-БД и CI/CD dev/main — 03.10.2026

Текущий поток: dev опубликован (`4594deb`, merge origin/main `29c95ac`), main остаётся
82dfde1. Первый CI dev прошёл все функциональные проверки, Lighthouse повторного старта
1606 мс при бюджете 1600 мс; бюджет сохранён. Перенос stage и выкатка ещё не выполнены.
Ниже старые проверки описывают момент подготовки; актуальный итог дописывается в конце.

## Решение

- `dev` → staging **5.42.107.126**, автодеплой после всех проверок и четырёх образов.
- `main` → prod **195.58.34.191**, автоматически после успешного CI; ручной Deploy для повтора/отката.
- Stage PostgreSQL **176.57.214.76**, prod **94.198.216.96**; stage Redis/Valkey
  **185.233.187.100**, prod **147.45.109.56**. Все эти сервисы созданы заказчиком в Timeweb.
- На сервере больше не создавать БД-контейнеры, включая отдельные БД GlitchTip.
  Локальные dev/CI одноразовые тестовые БД в Docker остаются.
- Stage домен staging.korzina-market.ru, prod korzina-market.ru. Старые stage хосты
  временно сохранены в Caddy для старых кнопок/вебхуков.
- **ЮKassa и замена Telegram-прокси отложены.** Пока рабочий relay seller-watcher
  (201.51.26.53). Новый tg-relay.korzina-market.ru имеет DNS, но HTTPS/runtime ещё не проверены.
- Дополнение заказчика: все бакеты приватные (сообщено, ACL повторно не проверены).
  Постоянные бэкапы/PITR/расписание дампов отложены; не отмечать выполненными. Копия данных
  при непосредственном переносе stage остаётся необходимой частью миграции.
- Оставить два реестра stage-korzina-registry/prod-korzina-registry. CI выбирает отдельные
  STAGE_/PROD_REGISTRY и credentials; registry сохраняется в release.env для отката.
  Точные hostname/credentials даны в .env через STAGE_/PROD_REGISTRY_TOKEN. Подтверждена
  авторизация Distribution HTTP 200 в обоих (token exchange api.timeweb.cloud), без push.
  Hostname нормализуется в hostname/korzina. Stage SOPS registry-учётка обновлена с проверкой
  round-trip в памяти; prod SOPS создан и проверен (см. ниже).
- Нужны **новые отдельные приватные сети** Корзины: текущие относятся другим проектам.
  Предложены korzina-stage 10.70.10.0/24 и korzina-prod 10.70.20.0/24, в той же зоне
  доступности, что сервисы. Тип текущих сетей/зоны и фактические приватные IP уточняются.
  Сети/переносы не создавались. После получения IP требуется адаптировать routing/guards
  managed-подключений, сохранить TLS hostname PG, проверить доступ с VPS, затем закрыть public.
- Первый bootstrap: STAGE_DEPLOY_ENABLED=false, публикация/сборка без stage rollout,
  ручной перенос/приёмка, затем true. По последнему уточнению заказчика prod автоматически выпускается после merge main и успешного CI.

GitHub 03.10.2026 после нового сообщения прочитан: STAGE_/PROD_DEPLOY_SSH_HOST/PORT/USER/
KNOWN_HOSTS, STAGE_/PROD_REGISTRY и STAGE_DEPLOY_ENABLED=false присутствуют и корректны.
Повторная проверка после установки prod-ключа: все шесть новых secrets SSH/registry присутствуют;
старые DEPLOY_SSH_KEY/REGISTRY_USERNAME/REGISTRY_PASSWORD в списке repository secrets отсутствуют.
Значения secrets не читались. Stage host ed25519 совпал
с локальным known_hosts, prod — с полученным keyscan; независимую сверку консолью здесь не делали.
DNS API token не даёт читать servers (403); автоматическое управление VPC не подтверждено.

**Уточнение владельца по двум новым скриншотам:** оба VPS находятся в Notification Bot Net,
все четыре managed-БД (PG/Valkey stage/prod) — в Intelligent Amalthea. В форме VPS показана
Москва MSK-1; зоны managed-кластеров ещё не подтверждены. Внешняя группировка stage/prod
на старой схеме не означает отдельные сети окружений. По иконкам документации Timeweb
Notification Bot Net похоже BGP (глобус), Intelligent Amalthea похоже OVN (монитор).
Это визуальный вывод, не проверка API. OVN docs говорят, что managed-сервис OVN → BGP
перенести нельзя; требуется подтверждение/путь от поддержки, прежде чем переносить БД.
Две новые отдельные сети остаются рекомендацией; готовый вопрос поддержке в MANAGED.md.
Владелец сообщил, что написал в поддержку; ответа пока нет. Агент сообщения не отправлял.
Prod bootstrap выполнен ниже; следующий шаг — подготовка переноса stage и публикация
workflow по отдельному поручению. Приватные сети и данные не переносились.

**Prod SSH проверен после действий владельца:** вход без пароля как deploy на 195.58.34.191
через ~/.ssh/korzina_ci_prod, BatchMode/IdentitiesOnly/publickey/StrictHostKeyChecking=yes успешен.
Отпечаток публичной части локального ключа совпадает с authorized_keys на сервере.
/home/deploy/.ssh — 700, authorized_keys — 600, владелец deploy:deploy; host ed25519 совпадает
с PROD_DEPLOY_SSH_KNOWN_HOSTS. Все шесть GitHub secrets присутствуют, но их содержимое и
авторизация именно из Actions не проверялись.

**Prod bootstrap выполнен 03.10.2026 по «давай попробуем»:** Ubuntu 26.04.1 LTS x86_64,
4CPU/16ГБ/48ГБ файловая система (около 45ГБ свободно до установки). Отдельный CI-ключ не
входит как root и deploy не имел sudo, но стандартный локальный административный SSH-ключ
успешно вошёл как root; пароли и новые права sudo не передавались/не выдавались.
prepare-server.sh исправлен: root/CI authorized_keys объединяются атомарно, существующие
ключи и опции сохраняются, дубли строк убираются; пустой/невалидный результат не заменяет
файл. Добавлены root/Ubuntu x86_64/environment guards и 7 тестов. Все **21** infra теста,
ShellCheck/bash syntax, Biome нового теста и SOPS check успешны.

Установлены Docker **29.8.2**, Compose **5.6.0**, SOPS **3.13.3**, age **1.2.1**. Бинарник SOPS
сверен с SHA256 официального release и передан с Mac (не приватный ключ). deploy в docker,
повторный CI SSH/Docker access успешен. /opt/tema/prod/release directory подготовлен,
/etc/tema — root:deploy 750, age.key — root:deploy 440. Swap 2ГБ; UFW 22/80/443 TCP,
443 UDP, 10050 только для трёх IP агента Timeweb. SSH publickey=yes, password/kbdinteractive=no,
root prohibit-password. Ключи CI/оператора сохранены; контейнеров приложения/БД нет.

Отдельный prod age public recipient установлен в .sops.yaml; infra/secrets/prod.env создан
зашифрованным (11 ключей: managed PG/Valkey, prod bot/DNS/registry, текущий relay,
новые уникальные IMGPROXY_KEY/SALT и ADMIN_TOTP_KEY). Round-trip расшифровки на prod и
Compose config проверены без plaintext-файлов/вывода секретов. Private age key остался на
prod; копия владельцем в менеджере паролей ещё не подтверждена. S3/мониторинг/ЮKassa в prod
SOPS пока не настроены; stage-секреты для них не копировались. Предоставлены только общие
локальные S3 keys без PROD_*; принадлежность/права нового prod bucket ещё уточняются.

Prod Docker login в собственный registry успешен; DOCKER_CONFIG был только во временном
/dev/shm и удалён после проверки. Образы не публиковались/не скачивались, приложение не
запускалось. Через SSH forwarding с prod VPS локальными драйверами подтверждены PG18.6,
CA/hostname/TLS, CREATE/unaccent/pg_trgm и public tables=0; Valkey9.1.0 PING/INFO/DBSIZE, keys=0.
Это проверка маршрута VPS → managed endpoints, не запуск application-container preflight.
DB/Redis writes, миграции, очереди, новые HTTPS, GitHub deploy и переносы не выполнялись.

## Credentials и реальные проверки

Локальный `.env` теперь: `STAGE_POSTGRESQL_HOST/PORT/USER/PASSWORD/DBNAME` и `PROD_*`,
`STAGE_REDIS_HOST/PORT/USERNAME/PASSWORD` и `PROD_*`. Полные STAGE_/PROD_DATABASE_URL
поддерживаются как fallback; отдельные POSTGRESQL_* имеют приоритет.
`BOT_TOKEN_STAGE`/`BOT_TOKEN_PROD`, `KORZINA_TIMEWEB_DNS_TOKEN` — aliases для SOPS.
`managed-env.mjs` нормализует и URI-кодирует credentials. Секреты по умолчанию не печатает.

Пароли `STAGE_REDIS_PASSWORD` и `STAGE_POSTGRESQL_PASSWORD` с `##` были без кавычек;
в локальном .env добавлены одинарные кавычки. Для Redis это исправило WRONGPASS.
Сборка нового PG URL проверена: пароль и имя БД round-trip совпадают с отдельными полями.

Публичные CA stage/prod, предоставленные заказчиком, лежат в `certs/` и входят в bundle.
SSL verify-full по IP не проходит SAN; подтверждены DNS-имена сертификатов:
`24156135dee29739dcebccd4.twc1.net` → stage PG IP,
`8502f571bae58d9e0c256c7c.twc1.net` → prod PG IP. Runtime CA путь `/run/certs/...`.

- Prod PostgreSQL **18.6**, TLS/CA/имя проверены, CREATE разрешён,
  unaccent/pg_trgm доступны, публичных таблиц 0. Новый read-only service-check проходит локально.
- Redis обоих окружений: PING/INFO/DBSIZE успешны, ключей 0, redis_version **7.2.4**.
  server_name=valkey, valkey_version=9.1.0 подтверждены; redis_version=7.2.4 — поле совместимости. TLS Redis **выключен**, как сообщил заказчик.
- Stage Redis PING успешен **также из работающего API-контейнера stage VPS**.
- Stage PostgreSQL первоначально **42501 permission denied for database** локально/с VPS.
  После повторного применения привилегий поддержкой 03.10.2026 **исправлено**: локально и
  с stage VPS PG18.6/TLS/CREATE на БД/public доступны, public tables=0. Доступны unaccent,
  pg_trgm, vector0.8.6. Миграции/CREATE EXTENSION/перенос каталога ещё не выполнялись.
- `@korzina_market_test_bot`: getMe/getChatMember успешны, administrator закрытого канала
  -1003772043383, can_invite_users/can_restrict_members=true. Старую заметку getChat 400
  считать историей до добавления админом.

## Подготовленный код/секреты

CI проверяет PR/dev/main, публикует только api/bot/worker/caddy; postgres-image убран.
Deploy проверяет способ запуска, ветку, точный SHA и зелёный push CI с image jobs;
prod не допускается из автоматического вызова. STAGE_DEPLOY_*/PROD_DEPLOY_* отдельные
repo variables/secrets, без fallback prod → stage при пропущенном секрете.

Compose использует DATABASE_URL/VALKEY_URL из SOPS, без PostgreSQL/Valkey сервисов/томов/
depends_on. Managed read-only preflight до миграций: версия/TLS/CREATE/расширения, Redis PING/INFO,
непустой stage каталог. Сравнивает источники всех существующих api/worker/bot (включая
остановленные контейнеры); переключение БД блокирует. Rollback старого контейнерного релиза
также блокируется. Метод первого переноса — остановить писателей, восстановить public/pgboss
и Redis/TTL, сверить, удалить только остановленные app-контейнеры без томов, новый выпуск.

`infra/secrets/staging.env` обновлён **в шифрованном виде**: DATABASE_URL, VALKEY_URL,
новый BOT_TOKEN_STAGE и DNS-токен. Прочие ключи сохранены. Расшифровка/round-trip выполнены
через SSH с `/etc/tema/age.key`, ключ не копировали, plaintext-файлы не создавали.
На сервере runtime/релиз/данные не менялись. Ошибка прав stage PG устранена поддержкой;
перенос каталога остаётся открытым.

Прод: host bootstrap/отдельный age recipient/базовый prod SOPS и registry login подтверждены
выше. Нужны резервная копия age владельцем, prod S3/мониторинг, подготовка каталога,
публикация образов и автоматическая выкатка после merge main. CI SSH-ключ установлен, вход проверен;
host key совпадает с GitHub variable. Stage age/SSH-ключ для prod не использовались.
Новая dev ветка/workflow ещё не опубликованы; GitHub variables и наличие secrets подтверждены.

Мониторинг: БД GlitchTip удалены из Compose, нужны отдельные managed URL; PG_EXPORTER_URL
для monitoring-учётки, VALKEY_URL для ACL Redis. Правила WAL-G перенесены в legacy/, не
загружаются managed Prometheus; добавлены alerts pg_up/redis_up (HTTP exporter может быть 200 при недоступной БД); legacy-тесты сохранены. Старые backup таймеры/тома не удалялись.
Managed backups/PITR/алерты/восстановление и права Redis на команды приложения ещё открыты.

Точный список GitHub settings, порядок выпуска prod и переноса —
[infra/deploy/MANAGED.md](../../../infra/deploy/MANAGED.md).

## Схема Timeweb от заказчика, 03.10.2026

Показаны два блока ресурсов stage/prod, registry stage-korzina-registry и
prod-korzina-registry по 5 ГБ, бакеты stage/prod-korzina-photos/pg-wal/pg-dumps по 10 ГБ.
Последующее уточнение: оба VPS в Notification Bot Net, четыре managed-БД в Intelligent
Amalthea; исходная схема не подтверждала отдельные сети окружений.
Первоначально в схеме бакеты подписаны публичными; затем заказчик сообщил о переводе всех
в приватные, ACL через API **не перепроверены**. Фото код читает через S3 auth/imgproxy.
Для managed-БД собственные WAL-бакеты пока не используются; нужны
provider backups и отдельно зашифрованный логический дамп/расписание/restore test.
VPS → PG/Valkey желательно через частную сеть после настройки адресов/TLS; публичные
подключения сейчас проверены. Публичный доступ ограничить нужными IP. До проверки
частного соединения публичный доступ не выключать. Redis TLS пока отключён.

Ресурсы по схеме: stage VPS 2CPU/2ГБ/40ГБ, PG 1CPU/2ГБ/20ГБ, Valkey 1CPU/2ГБ/10ГБ;
prod VPS 4CPU/16ГБ/50ГБ, PG 4CPU/8ГБ/80ГБ, Valkey 2CPU/8ГБ/20ГБ.
Из-за диска prod 50ГБ IMGCACHE_MAX_SIZE уменьшен с 40g до 10g в подготовленном конфиге;
сервисы не перезапускались. Остальные бюджеты/лимиты приложений не менялись.

Два registry оставлены решением заказчика; веточная маршрутизация CI подготовлена,
URL/credentials предоставлены, авторизация обоих проверена, stage SOPS обновлён.
Работающие серверы ещё используют прежний registry
и фото-bucket/ключи S3. Новые фотобакеты
нельзя подставлять до копирования старых objects с сохранением ключей images/uploads/avatars
и проверки размеров/хешей. Старые бакеты/реестр не удалялись.

В обоих PG проверена доступность pgvector **0.8.6** в pg_available_extensions;
CREATE EXTENSION/индексы этапа 8 не запускались. После замены stage CA и повторного применения
привилегий поддержкой stage подключается локально/с VPS.

## Финальная локальная проверка подготовленной инфраструктуры

Успешны 14 Node-тестов deploy/CI/normalization/bundle, 5 API guard-тестов, repo typecheck/lint,
API build, actionlint/shellcheck, promtool active/legacy tests, Compose stage/prod/monitoring
и release bundle с CA/SOPS. Caddy adapt с текущим модулем Timeweb успешен без reload.
Чтение DNS обеих зон korzina-market.ru/seller-watcher.ru новым токеном вернуло HTTP 200;
ACME TXT write/новые сертификаты не проверялись. Git diff --check успешен.
Новые CI/workflow не опубликованы, новых image push/deploy/переноса данных не было.
После registry правок повторно проверен реальный stage bundle с CA/новым registry/SOPS;
канонические значения совпали с локальными aliases, Compose не содержит БД-сервисов.

## Текущее поручение: публикация dev и перенос stage

03.10.2026 заказчик разрешил коммит/пуш/выкатку dev, main сольёт сам. Уточнил:
prod автоматически после успешного push CI main. Оба токена getMe проверены; настоящий
prod username @korzina_market_bot, stage @korzina_market_test_bot. Stage/prod SOPS
обновлены из .env с round-trip без plaintext-файлов. Добавлен read-only getMe preflight
через текущий relay и блокировка неверного бота до миграций. Stage пока на прежнем
релизе 82dfde1/контейнерных БД; перенос и новая выкатка ещё не выполнены.

Prod relay: после добавления владельцем 195.58.34.191 в RELAY_ALLOW_IPS getMe с prod
успешен, username korzina_market_bot. Новому prod-боту подтверждены admin/invite/restrict
в прод-канале через прямой read-only Bot API. Stage-баннеры пусты, кэш file_id старого бота
отсутствует. С VPS stage проверены SET/SCAN/DUMP/RESTORE ABSTTL/PEXPIRETIME/DEL Valkey
на временных ключах с очисткой. Target stage остаётся пустым. Для первого prod добавлен
seed базовых настроек после миграций и до запуска писателей, на следующих релизах/откатах
seed не запускается. Stage данные в prod не копируются.

Registry deploy дополнительно проверен на quoted dotenv credentials: кавычки снимаются без
source/eval и интерполяции. Docker config с pull token хранится только в tmpfs и удаляется
после скрипта. Все 22 infra теста и ShellCheck прошли. Prod getMe через relay после
действий владельца подтверждён с prod VPS.

## Перенос stage выполнен 03.10.2026

Dev adb9717: CI 37130381880 успешен (все проверки/четыре образа), первоначальный Deploy
37131433921 успешен из GitHub Actions. Четыре писателя остановлены, зашифрованные финальные
копии сохранены в /opt/tema/staging/migration-20261003/ (postgres.final.dump.age ~11МБ,
valkey.final.jsonl.age). Full public+pgboss восстановлен в пустой managed stage, совпали
число строк/MD5 полного содержимого всех 45 таблиц и sequences. 7973 товара, 132 поставщика,
26607 ready-связей фото, 5 пользователей, 22 миграции, платежи/согласия/outbox сохранены.
Все 27 ключей Valkey восстановлены DUMP/RESTORE ABSTTL, значения и абсолютные TTL сверены,
expired=0. Только остановленные app-контейнеры удалены после проверки; старые PG/Valkey
контейнеры/тома сохранены. Новый preflight в API-контейнере подтвердил PG18/TLS/CREATE,
Valkey9.1.0 и getMe korzina_market_test_bot. Все семь app-сервисов healthy.

Новый landing/admin HTTPS 200. Mini App HTTPS ещё ожидает: secondary ACME validator
сначала NXDOMAIN, потом устаревший TXT; добавлена propagation_delay 6m при прежнем
propagation_timeout 20m. Caddy adapt/validate успешен, candidate применён runtime reload
(после публикации новый образ заменит временную конфигурацию). Успех app HTTPS и выкатка
этой TLS-правки пока не подтверждены. Старый app.staging.seller-watcher.ru/api/health 200.

Живые HTTP через сохранённый старый stage hostname после переноса: bootstrap с новым bot
HMAC 200 (со старым 401), 15 tiles/13 roots, WB flag true; текстовый поиск 30 товаров,
детали товара/AVIF/WebP 200; fixture inactive → suppliers 402, триал не стартовал.
Артикул 103366108 ready/30 кандидатов за 3155 мс, общая корзина ready/30 позиций за
14845 мс. Временные auth/search-сессии удалены, профиль/доступы реальных пользователей
не менялись. Использовалась существующая тестовая identity «Проверка».

6m delay прошла staging ACME validation, но production HTTPS ещё не готов. TXT по DNS
оказался TTL600, поэтому delay увеличена до 12m, новым TXT задан dns_ttl 5m. Candidate
снова прошёл adapt/validate и runtime reload. Доверенный app HTTPS ещё не подтверждён;
не считать завершённым по тестовому сертификату. CI bcab352 прошёл все проверки/образы.
