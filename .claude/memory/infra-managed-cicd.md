# Managed-БД и CI/CD dev/main — 04.10.2026

## Архивы и дампы переведены в новый аккаунт — 04.10.2026, текущий срез

- По поручению владельца убраны рабочие зависимости БД/бэкапов от старого аккаунта.
  `tema-pg-wal/staging-v2/` → `stage-korzina-pg-wal/staging-v2/`: 9157 объектов,
  308707339 байт; `tema-pg-dumps/staging/` → `stage-korzina-pg-dumps/staging/`:
  20 файлов, 33210762 байта. Исторических prod-архивов не было; не копировать stage WAL
  под видом prod. Все обнаруженные версии имели уникальные ключи, delete markers не было.
  После остановки писателя списки ключей/размеров совпали; каждый объект скачан с обеих
  сторон и проверен по SHA-256. Источники в старом аккаунте не удаляли.
- Отчёт: новый stage WAL бакет `migration-20261004/archive-transfer.json`.
  Старый PostgreSQL образ перенесён в новый stage registry как
  `korzina/legacy-postgres:pg18-4e5689b3f81a`; digest совпал с исходным 3d049e03fde4….
  WAL-G libsodium ключ и metadata восстановления сохранены **вне S3**:
  `infra/secrets/legacy-staging-backup.json`, SOPS под локальным off-host ключом stage.
  Приватный ключ старых `.dump.age` относится к прежнему получателю age1375m65…;
  его наличие/расшифровка исторических дампов не проверялись, байты переноса проверены.
- Старые `tema-staging-postgres-1`/`tema-staging-valkey-1` остановлены, restart=no,
  затем удалены без `-v`; `tema-staging_pgdata`/`tema-staging_valkeydata` сохранены.
  Старые base/dump timer и service замаскированы, wrapper/backup.env перенесены в архив.
  Из действующего stage app SOPS убраны три неиспользуемых WALG_* секрета,
  остальные значения проверены round-trip без изменений; prod таких ключей не имел.
  Сессия auth старого registry удалена из Docker config deploy. Previous-релизы обоих
  VPS также проверены: новые registry/photo credentials/managed PG; stage previous SOPS
  очищен от неиспользуемых WALG keys. HTTP обоих Mini App 200. Действующие семь app
  сервисов обоих VPS остались healthy; Compose stage проверен без вывода секретов.
- Новый `infra/backup/managed/backup.py` снимает полную managed-БД и globals без паролей
  ролей через PostgreSQL client18.6/TLS verify-full, шифрует pipe в age, загружает в новый
  pg-dumps бакет окружения и скачивает для SHA-256. Plaintext dump на диск не пишется.
  Манифест создаётся последним; failure не обнуляет last_success метрику. 6 регрессионных
  тестов backup + 27 deploy infra тестов, bash syntax, JSON formatting и systemd unit verify успешны.
- Stage timer 04:15 МСК + до 10 минут, prod 04:30 + до 10 минут, Persistent=true;
  оба enabled. Versioning новых pg-dumps бакетов включён и повторно прочитан через S3 API;
  публичных AllUsers/AuthenticatedUsers grants нет. SOPS configs в
  `infra/secrets/staging.backup.json`/`prod.backup.json`, сервер `/etc/korzina-backup/`.
  Off-host приватные ключи только на Mac владельца:
  `~/.config/korzina/backups/stage-20261004.agekey` и `prod-20261004.agekey` (0600/0700).
  **Владельцу сохранить их в менеджере паролей/другой защищённой копии вне Mac.**
  Копии private keys на VPS/в S3 не делались. Первые служебные дампы при установке были
  под SOPS-ключами VPS; текущие расписания используют отдельные off-host recipients.
- Последние дампы обоих окружений скачаны, расшифрованы локальными off-host ключами
  и полностью восстановлены в изолированных локальных PostgreSQL18 тестовых контейнерах:
  45 public/pgboss таблиц, 7973 товара, 132 поставщика, 44 категории. Тестовые контейнеры
  с tmpfs и network=none удалены. В действующие БД восстановление не выполнялось.
  Временная ошибка prod restore была гонкой init/restart тестового PostgreSQL;
  исправлена ожиданием завершения init плюс pg_isready, повторный полный restore успешен.
- Владелец добавил KORZINA_TIMEWEB_DATABASE_TOKEN. DB API200 видит новые PG кластеры:
  stage4215727/prod4215729, физические автобэкапы daily/enabled/copy_count1.
  Созданы свежие snapshots 105913365/105913369, оба done (04.10 МСК).
  Клиентские роли managed PG: archive_mode=on, superuser=false, replication=false,
  can_set_archive_command=false. Это не позволяет перенаправить живой WAL простой сменой
  bucket в клиенте и не подтверждает PITR. Provider restore test/PITR7–14дней, ретеншн,
  второй провайдер, мониторинг уведомлений открыты. Новая сеть/ЮKassa/relay отложены.
- Ранбук: `infra/backup/managed/README.md`. Старые S3/registry больше не нужны текущему
  приложению/архиву; сам старый relay пока нужен до приёмки нового. Старый аккаунт/
  бакеты/registry в этом заходе не удалялись. Коммит/пуш не запрашивались и не выполнялись.

## Проверка зависимостей до переноса архивов — 04.10.2026

Владелец сообщил об отзыве management-токенов старого аккаунта. S3_TIMEWEB_TOKEN
перечисляет только шесть новых stage-/prod-korzina-* бакетов; access_key photo-бакетов
совпадает с runtime API, worker/imgproxy используют ту же пару. Photo List/GET/PUT/
worker GET/DELETE собственного временного PNG успешны на stage/prod; HEAD404 после
очистки. Прямой origin GET из каждого VPS также200, поэтому проверка не зависит от imgcache.
Четыре новых backup-бакета List200, пока пустые; это не успешный managed-бэкап.
Новые registry auth/manifest200 для всех четырёх образов обоих релизов, GitHub variables
указывают новые адреса. На обоих VPS также проверены auth/manifest/config blob четырёх
образов — HTTP 200; выданы pull/push, пробный push не выполнялся.
Management registry API с S3/DNS-токенами403 означает ограниченные
права этого токена; Docker Registry использует собственные STAGE_/PROD_REGISTRY_TOKEN.

Сохранённый PostgreSQL stage всё ещё имеет рабочие старые S3-ключи: List старых
tema-pg-wal/staging-v2 и tema-pg-dumps/staging200, есть объекты. Archiver:9115 архивов,
failed_count0, last_archived_time03.10.2026 14:56:01UTC. Токены управления Timeweb,
S3 Access/Secret и registry token — отдельные полномочия; 403 сам по себе не устанавливает
владельца аккаунта. Положительные проверки нового приложения не отменяют старые контейнеры,
таймеры и образ в tema-registry. Всё старое удалять до их вывода/сохранения архивов нельзя.
Новые токены для работающих photo/registry соединений сейчас не требуются; никаких
удалений/остановок/смены credentials в этом заходе не сделано.

Поручение владельца по **новому ретранслятору**: после подготовки проверить скорость
(p50/p95, ошибки/таймауты с stage и prod VPS) и работу (getMe, TLS/продление, health,
403 без ключа/чужого IP, отсутствие логов токенов, реальный long polling stage-бота).
Не запускать второй getUpdates consumer того же бота. Сначала приёмка stage, затем prod;
текущий relay оставлять до успешного переключения. Новый IP/SSH пока не предоставлены,
пробы нового сервера не выполнены.

## Состояние приложения 03.10.2026 (бэкапы обновлены разделом выше)

**Переезд приложения завершён, актуальные релизы после PR #10:** stage
`70649fd87886fb78d1606050695242ca67410b91`, prod
`70ae1f89d4c83e95e2ff22dbcefa3f5920359ea7`. Владелец слил
[PR #10](https://github.com/noobmaster-ru/tema/pull/10); полные CI/автоматические Deploy
[stage 37149595088](https://github.com/noobmaster-ru/tema/actions/runs/37149595088) и
[prod 37150539206](https://github.com/noobmaster-ru/tema/actions/runs/37150539206) успешны.
Current release-ссылки, образы в новых registry и семь healthy app-сервисов каждого VPS
повторно проверены по SSH. На обоих стендах read-only сверены 7973 товара/132 поставщика/
44 категории/26607 связей фото. API/worker используют только photo-бакет своего окружения.
Приёмка владельцем, мониторинг/регулярные managed-бэкапы и прочие открытые пункты сохраняются.

Следующие абзацы — история первых выпусков, а не текущий HEAD:

Stage перенесён на managed PostgreSQL/Valkey, новый домен и @korzina_market_test_bot.
CI [37133648482](https://github.com/noobmaster-ru/tema/actions/runs/37133648482) и Deploy
[37134320534](https://github.com/noobmaster-ru/tema/actions/runs/37134320534) для `61ed865`
успешны. Все семь app-сервисов healthy, новый app/landing/admin HTTPS 200; сертификат
app — доверенный Let's Encrypt (YE2). STAGE_DEPLOY_ENABLED=true уже выставлен в GitHub.
Техническая проверка успешна; приёмка владельцем в Telegram ещё открыта.

`dev` опубликован от 4594deb + merge origin/main 29c95ac. Финальный stage CI/автодеплой
[37135078645](https://github.com/noobmaster-ru/tema/actions/runs/37135078645) для `9dc65c1` успешен,
PR CI37135160613 также success. Владелец слил [PR#9](https://github.com/noobmaster-ru/tema/pull/9)
в main `144425d` 03.10.2026 16:10UTC. Первый prod CI/автодеплой
[37135907901](https://github.com/noobmaster-ru/tema/actions/runs/37135907901) успешен,
7app-сервисов healthy; getMe/preflight/seed подтверждены. Dev fast-forward синхронизирован
с origin/main. В16:33UTC получены доверенные production ACME-сертификаты app/root/admin. Новый prod
HTTPS Mini App/health/admin/offer/privacy200, stage offer/privacy также200. Причина временной
недоступности при первом запуске — ожидание DNS-0112m, без отдельной ошибки страниц.
Первый CI dev имел только Lighthouse warm LCP 1606/1600 мс; последующие полные CI прошли,
бюджет не изменён. Регулярные бэкапы/PITR, VPC, новый прокси и ЮKassa остаются открытыми.

## Решения и адреса

- `dev` → staging **5.42.107.126**, автоматически после шести проверок и четырёх образов.
- `main` → prod **195.58.34.191**, автоматически после зелёного CI и образов — последнее
  уточнение заказчика. Ручной Deploy → Run workflow оставлен для повтора/отката.
- Stage PG **176.57.214.76**, DNS **24156135dee29739dcebccd4.twc1.net**; prod PG
  **94.198.216.96**, DNS **8502f571bae58d9e0c256c7c.twc1.net**. PostgreSQL18.6,
  CA + verify-full по DNS, не IP (SAN). Публичные CA в certs/. CREATE и доступность
  unaccent/pg_trgm/vector0.8.6 подтверждены. pgvector/индексы этапа 8 не подключались.
- Stage Valkey **185.233.187.100**, prod **147.45.109.56**, Valkey9.1.0,
  redis_version7.2.4; TLS выключен по настройкам владельца. Оба PING/INFO успешны.
- Серверные БД-контейнеры не создавать. Локальные/CI одноразовые БД Docker сохранены.
- Stage домен staging.korzina-market.ru; prod korzina-market.ru. Старые stage aliases
  seller-watcher временно сохранены для прежних кнопок/вебхуков.
- Подтверждённый prod username **@korzina_market_bot**, не @korzina_maket_bot из сообщения.
  Stage **@korzina_market_test_bot**. Оба имеют admin/invite/restrict в своих каналах.
- **ЮKassa и замена Telegram-прокси отложены.** Рабочий relay остаётся
  tg-relay.seller-watcher.ru (**201.51.26.53**). Владелец добавил prod IP в RELAY_ALLOW_IPS;
  getMe через relay с prod VPS теперь 200 / korzina_market_bot. Новое имя relay имеет DNS,
  но HTTPS/runtime на нём ещё не подтверждены. Секрет relay нигде в заметках не сохранять.
- Stage использует **stage-korzina-photos**, prod — **prod-korzina-photos**. API ACL
  обоих photo-бакетов проверен: публичных grants нет, анонимное чтение оригинала — 403.
  42483 каталожных объекта совпали с источником по размеру/ETag; пути images/, uploads/
  и аватаров сохранены. Подробности ниже. Lifecycle/CORS и изоляция S3-учёток ещё открыты.
- Два registry: stage-korzina-registry.registry.twcstorage.ru/korzina и
  prod-korzina-registry.registry.twcstorage.ru/korzina. Stage образы опубликованы/работают,
  prod образы также опубликованы и работают после merge PR #10/успешного main CI.

## Фактический перенос stage

1. Пустые managed stage цели проверены. Четыре писателя api-1/api-2/bot/worker остановлены.
2. Full pg_dump public+pgboss и Redis SCAN/DUMP с PEXPIRETIME зашифрованы age на stage:
   /opt/tema/staging/migration-20261003/postgres.final.dump.age (~11МБ),
   valkey.final.jsonl.age; source-metadata.json хранит только counts/digests.
3. PG восстановлен одной транзакцией с exit-on-error/no-owner/no-acl. На момент
   восстановления совпали row counts и MD5 полного содержимого всех **45 таблиц**, sequences.
   7973 товара, 132 поставщика, 26607 ready-связей фото, 5 пользователей/identities,
   22 миграции; платежи/подписки/возвраты/согласия/outbox/pgboss сохранены.
4. **27 ключей** Valkey восстановлены DUMP/RESTORE ABSTTL: значения и абсолютные expiry
   совпали, expired=0. Проверены SET/SCAN/DUMP/RESTORE/PEXPIRETIME/DEL временными ключами.
5. После проверки удалены только остановленные app-контейнеры, без томов. Прежние PG/Valkey
   контейнеры и тома сохранены до отдельной приёмки. Они работают, но приложение их не использует.
6. Первый CI/Deploy adb9717: 37130381880/37131433921 — success. Затем TLS-релиз `61ed865`
   выкачен через Actions; HTTP и managed preflight успешны. Stage GitHub SSH/registry проверены
   фактической выкаткой. STAGE_DEPLOY_ENABLED=true включает следующий автоматический выпуск dev.

Прежний релиз 82dfde1 защищён как источник переноса. Rollback на контейнерную инфраструктуру
блокируется; не запускать старый deploy/infra или migrate-helper повторно по непустой цели.
Зашифрованные копии/старые тома не удалять. Регулярные provider backups/PITR/dump/restore test
отложены; одноразовая копия переноса не закрывает эти задачи. После возобновления worker
нормальные записи очереди/профиля меняются; контрольные суммы относятся к моменту восстановления.

## Проверки нового stage

После trusted HTTPS на app.staging.korzina-market.ru:
- bootstrap нового bot HMAC200, старого401; 15 tiles/13 roots, WB=true;
- текстовый поиск30 товаров, детали товара, фото AVIF/WebP200;
- существующая тестовая identity «Проверка» inactive → suppliers402, триал не стартовал;
- WB103366108 ready30 кандидатов за872мс; basket dmahzi7xeu ready30 позиций за6541мс.
  Это один повторный прогон с кэшем, не p95/нагрузочная проверка или оценка качества аналогов.
- временные auth/search sessions удалены; новые реальные пользователи/оплаты/сообщения не создавались;
  При очистке диагностического WB результата удалять также его dedup/owner mappings: удаление
  только session оставляет ссылку и искусственно даёт410 при повторе. Два тестовых orphan mappings
  очищены с проверкой владельца, повтор после `61ed865` успешен (305мс/4378мс с кэшем).
- getMe и menu button нового бота подтверждены: новый app-домен, ?v=<build>.

Caddy сначала получал NXDOMAIN/устаревший TXT у вторичных ACME-валидаторов. TXT имел TTL600;
6m delay прошла staging ACME, но этого недостаточно для доверенного production cert.
Рабочая конфигурация: propagation_delay12m, dns_ttl5m, propagation_timeout20m; после неё
trusted app HTTPS200. Временный reload заменён опубликованным образом `61ed865`.
Тестовый сертификат и green Deploy сами по себе не доказывают готовность HTTPS.

## Код, секреты и ловушки

- CI PR/dev/main: lint/types/tests+codegen/build+size/E2E/Lighthouse; четыре api/bot/worker/caddy
  образа. Deploy строго проверяет ветку/роль/IP/SHA/green CI, запрещает старые DB-container SHA.
- service-check: read-only getMe через relay, guard username/PG TLS/version/CREATE/extensions,
  Valkey PING/INFO, непустой stage каталог. Сравнивает endpoints всех существующих писателей,
  даже stopped; смена БД без отдельного переноса блокируется. Все 6 API guard-тестов прошли.
- Managed normalization поддерживает *_POSTGRESQL_* / *_REDIS_* / *_REGISTRY_TOKEN;
  ##-пароли в локальном .env заключать в кавычки, URL строятся с URI encoding.
- BOT_TOKEN_STAGE/PROD, KORZINA_TIMEWEB_DNS_TOKEN маппятся в канонические runtime-поля.
  Stage23/prod11 SOPS-ключей round-trip проверены в памяти, без plaintext-файлов/копии age на Mac.
- env_get снимает внешние dotenv-кавычки без source/eval/интерполяции; Docker config с token
  хранится только tmpfs и очищается. 22 infra теста + ShellCheck/actionlint/lint/types/build успешны.
- deploy.sh compose всегда использует current release, даже если вызван из нового bundle.
  Для проверки нового bundle вызывать docker compose с его envfiles явно; deploy использует SCRIPT_REL.
- Managed monitoring убрал БД GlitchTip из Compose, требует отдельные PG/Valkey credentials;
  PG/Redis exporter up alerts есть, WAL-G правила только legacy. Runtime мониторинга ещё не принят.

## Prod host и оставшаяся работа

Ubuntu26.04.1, 4CPU/16ГБ/48ГБ FS; Docker29.8.2/Compose5.6.0/SOPS3.13.3/age1.2.1.
Swap2ГБ, UFW22/80/443TCP+443UDP,10050 только Timeweb agent IP; password/kbd SSH off,
root prohibit-password. Deploy в docker; prepare-server объединяет authorized_keys атомарно,
CI/операторские ключи сохранены (7 bootstrap тестов). CI-ключ ~/.ssh/korzina_ci_prod не root.
SSH deploy без пароля и known_hosts совпали; первый prod Deploy из Actions подтвердил CI-ключ/pull.

Отдельный prod age private /etc/tema/age.key root:deploy440 остался на сервере; его резервная
копия владельцем в менеджере паролей **не подтверждена**. Prod SOPS11keys: managedPG/Valkey,
правильный bot/DNS/registry/relay, новые IMGPROXY_KEY/SALT/ADMIN_TOTP_KEY. Round-trip/Compose7services/
registry login успешны. PG/Valkey доступны с prod; первый preflight/migrations/seed/appdeploy прошли.
Первый prod выполнил migrations + seed до запуска писателей: plans1/settings1/FAQ8/categories19.
Products0 на момент проверки; новые пользователи уже могут приходить через работающего бота.
Menu button: https://app.korzina-market.ru/?v=144425d6749f. GetMe/preflight PG TLS/Valkey успешны.
Первый prod выполняет migrations + seed базового тарифа/settings/FAQ/categories до запуска писателей;
последующие релизы/откаты не seed. Stage users/payments/catalog автоматически не копируются.
Первоначально prod S3/каталог отсутствовали; теперь подключены и проверены, см. следующий блок.
Мониторинг открыт; credentials ЮKassa в prod не заданы.

Оба VPS в Notification Bot Net, все4managedDB в Intelligent Amalthea. По иконкам BGP/OVN —
только вывод, API не подтвердил. Владелец написал поддержке о новых изолированных stage/prod
сетях; ответа пока нет. Managed OVN→BGP может иметь ограничения; не переносить/не выключать
public до подтверждения адресов/routing/TLS. Текущие guards закрепляют публичные endpoints,
при частной сети нужно адаптировать guards и сохранить PG hostname verify-full.

Ранбук и точные GitHub settings: [MANAGED.md](../../../infra/deploy/MANAGED.md).
Этап8 качества WB не начат, этап9 пилота отложен. Приёмку владельцем, новую сеть, бэкапы,
приёмку prod владельцем, мониторинг и остальные живые платежные сценарии не отмечать выполненными.

## S3 и наполнение prod — 03.10.2026, актуальное дополнение

Владелец уже скопировал объекты. Повторной загрузки не выполняли. Подключены **stage-korzina-photos**
для stage и **prod-korzina-photos** для prod: S3_BUCKET/upload origins, IMG_SOURCE_PREFIX,
S3 ключи API/worker и IMGPROXY_S3 ключи обновлены; прочие SOPS значения сохранены.
Stage23/prod15 ключей round-trip проверены без plaintext-файлов. В обоих бакетах43209 объектов;
все42483 объекта, на которые ссылается каталог, совпадают с прежним stage по размеру/ETag,
недостающих/конфликтующих0. ACL обоих бакетов прочитан, публичных grants нет.
Общая выданная S3-учётка читает оба новых бакета; изоляция прав/read-only imgproxy не проверена.
Lifecycle/CORS новых бакетов не переносились автоматически и ещё не проверены.

В prod отсутствовали товары/поставщики, были только19 seed категорий; поэтому проблема была
не только в S3. Через infra/deploy/catalog-bootstrap.mjs перенесены7 каталожных таблиц одной
транзакцией:44 категории/15 плиток/132 поставщика/132 связи категорий/203 контакта/
7973 товара/26607 связей фото. Сохранены prod UUID прежних категорий/плиток, FK сопоставлены;
FTS/версия кэша — штатные триггеры. Содержимое25 остальных public-таблиц и настройки сверены
в транзакции;2 prod пользователя сохранены. Stage пользователи/платежи/согласия/pgboss/Redis
не копировались. Audit_log получил только запись catalog_bootstrap.
Encrypted catalog-before/source-catalog snapshots лежат на prod в
/opt/tema/prod/catalog-bootstrap-20261003/; config/SOPS before — на каждом VPS в s3-switch-20261003/.

Runtime-конфигурация применена штатным deploy.sh на уже зелёных образах prod144425d/stage1d6c256;
никаких новых образов вне CI. Семь app-сервисов обоих стендов healthy. Prod version2→3,
stage33541→33542; FLUSHDB не использовался. На обоих новых app-доменах bootstrap/категории/
подкатегории/списки/текстовый поиск200,13 корней+31подкатегория+15плиток;8 товаров×AVIF/WebP
(16 картинок) и аватар поставщика200. Временные auth sessions удалены.
27 infra-тестов/3 интеграционных теста на одноразовых PostgreSQL прошли, lint/db typecheck/SOPS check зелёные.
Каталожный bootstrap после заполнения prod повторно запрещён; новые товары — штатным batch/админкой.
Новые batch-манифесты должны указывать новый бакет окружения, исторические автоматически не переписываются.
Ранбук: infra/deploy/MANAGED.md, раздел S3 и каталог prod. Приёмка в Telegram владельцем открыта.

## Вывод старых S3/registry: зависимости проверены 03.10.2026

Пользователь спросил, можно ли удалить старые `tema-staging-images`, `tema-prod-images`,
`tema-pg-wal`, `tema-pg-dumps` и `tema-registry` со скриншота. Это вопрос о возможности,
а не поручение удалять. Никаких удалений/остановок не делали.

- Текущее приложение stage/prod и Actions используют новые photo-бакеты/два новых registry.
  `tema-staging-images` остаётся старым источником/резервом фотографий; 42483 каталожных
  объекта подтверждены в обоих новых бакетах. `tema-prod-images` на скриншоте пустой,
  live содержимое/версии этого старого бакета в текущем заходе не проверялись. Вывод этих
  бакетов возможен отдельно после проверки нужных объектов/ручной приёмки фото.
- На stage **ещё работает** `tema-staging-postgres-1` с `PG_WAL_ARCHIVE=on`,
  `s3://tema-pg-wal/staging-v2`, `s3://tema-pg-dumps/staging`; старый Valkey тоже сохранён.
  `tema-backup-base.timer` и `tema-backup-dump.timer` присутствуют во включённом расписании.
  Это резерв прежней БД; наличие расписания не подтверждает свежий успешный бэкап managed-БД.
  Удалять архивный бакет при таком PostgreSQL нельзя: неудачный wal-push может накопить WAL
  до заполнения диска. Сначала определить хранение старых копий/ключей, завершить сохранение
  и остановить старых писателей/таймеры в рамках отдельной задачи.
- Старый PostgreSQL использует образ
  `tema-registry.registry.twcstorage.ru/tema/postgres:pg18-4e5689b3f81a`.
  Работавший контейнер переживёт удаление registry, но повторное скачивание/восстановление
  прежнего образа станет недоступным. Старый registry выводить после решения по архиву
  прежней БД/образов; два новых registry сохранять.
- Новые `stage-/prod-korzina-pg-wal` и `*-pg-dumps` сами по себе не подтверждают
  настройку бэкапов managed PostgreSQL. Provider backups/PITR/restore test всё ещё открыты.
  Снимки переноса и прежние тома/ключи не удалять автоматически.

## FirstByte: исследование кандидата на Telegram-relay, 03.10.2026

Поручено изучить перенос с Timeweb; VPS ещё не заказан и не развёрнут, никаких изменений
действующего relay/DNS/secrets не сделано. Размещение — только Caddy reverse proxy Bot API
(`/bot*`, `/file/bot*`), два российских VPS разрешены по IP и X-Relay-Key; текущий бот/API/worker
продолжают выполняться в РФ. Telethon/MTProto сборщика не проходит через этот Bot API relay.
Фото каталога/БД/эмбеддинги не размещать на этом VPS. Логи URI/тел запросов отключены;
TLS-сертификаты сохраняются, транзит запросов всё равно содержит данные Bot API.

Кандидат для покупки — **EU-KVM-SSD-1-AMS**, Амстердам: 1 vCPU/1024 МБ/10 ГБ SSD,
200 Мбит/с, 4 ТБ/мес; публичная цена 429 ₽/мес (рядом указано 598 ₽). Аналогичный
EU-KVM-SSD-1-FRA во Франкфурте имеет те же параметры/публичную цену. Это инженерная
оценка достаточности для одного Caddy и двух ботов, а не нагрузочный тест. START
768 МБ/5 ГБ дешевле (259 ₽), но запас для ОС/Docker/обновлений меньше; 2 ГБ/20 ГБ
вариант указан за 759 ₽. Цена/наличие в авторизованном заказе не проверены: биллинг
открывает авторизацию. На страницах есть ограничения младших тарифов, включая смену IP;
перед оплатой уточнить точные условия и доступ к api.telegram.org с конкретного адреса.

Источники: [Амстердам](https://firstbyte.ru/vps-vds/netherlands/),
[Франкфурт](https://firstbyte.ru/vps-vds/germany/).
Безопасный порядок переноса: новый VPS/SSH/Caddy/TLS → getMe с обоих российских VPS,
403 без ключа, проверка long polling и отсутствие логов → переключение stage → prod;
прежний relay оставить до приёмки. Поведение нового IP/маршрута не выводить из рекламы провайдера.
