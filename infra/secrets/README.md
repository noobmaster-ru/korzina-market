> Решение 03.10.2026: БД stage/prod теперь managed Timeweb; текущие ключи и порядок
> подготовки — [MANAGED.md](../deploy/MANAGED.md). Ниже инструкции WAL-G/локального
> PostgreSQL сохранены как архив; они не входят в новый серверный Compose. Отдельный prod
> age и базовый prod SOPS созданы/проверены 03.10.2026; S3/мониторинг и копия ключа в менеджере
> паролей ещё открыты, ЮKassa отложена. Приложение prod пока не выкачено.

# Секреты staging и прода

Секреты хранятся в git только в зашифрованном виде: sops + age (PLAN §13.3, CLAUDE.md, правило 5).

С 04.10.2026 active app SOPS не содержит старых WAL-G credentials. Managed-дампы используют
отдельные `staging.backup.json`/`prod.backup.json`, зашифрованные ключами соответствующего
VPS; их age recipients для содержимого дампов — отдельные off-host ключи владельца.
`legacy-staging-backup.json` хранит ключ/metadata исторического WAL-G под off-host ключом
stage, вне S3 и старого аккаунта. Ранбук и пути: [managed backup](../backup/managed/README.md).
Таблицы WAL-G ниже относятся к архивной контейнерной схеме.

| Файл | Окружение | Кто может расшифровать |
|---|---|---|
| `staging.env` | staging (текущая машина 8 ГБ) | ключ age staging: `/etc/tema/age.key` на её VPS + менеджер паролей |
| `prod.env` | прод | ключ age прода: `/etc/tema/age.key` на прод-VPS + менеджер паролей |

Формат — dotenv. Правила шифрования лежат в [`.sops.yaml`](../../.sops.yaml), работа с файлами идёт через [`scripts/secrets.sh`](../../scripts/secrets.sh). Зашифрованные staging/prod файлы заведены; prod содержит базовые секреты и требует завершения настройки перед выпуском.

## Первичная настройка окружения

1. **Ключ age на VPS окружения:**
   ```sh
   sudo install -d -m 750 -o root -g deploy /etc/tema
   sudo age-keygen -o /etc/tema/age.key        # публичный ключ печатается в stderr
   sudo chown root:deploy /etc/tema/age.key && sudo chmod 440 /etc/tema/age.key
   ```
   Приватный ключ (содержимое файла) сохранить в менеджер паролей. Больше нигде ему лежать нельзя: ни в репозитории, ни в CI, ни на рабочих машинах.
2. **Публичный ключ** (`age1…`) вставить в `.sops.yaml` вместо плейсхолдера нужного окружения. Пока там плейсхолдер, sops шифровать откажется.
3. **Файл секретов** собрать локально во временном файле по списку ниже, затем:
   ```sh
   scripts/secrets.sh encrypt staging /tmp/staging.env && rm /tmp/staging.env
   scripts/secrets.sh check
   ```

Для шифрования достаточно публичного ключа. Для `edit`, `decrypt` и `rotate` нужен приватный — на время команды:
```sh
SOPS_AGE_KEY="$(<достать из менеджера паролей>)" scripts/secrets.sh edit staging
```

## Что лежит в файле

Обязательные переменные: без них `docker compose config` в `deploy.sh` падает. Полный список переменных — в `infra/compose.prod.yaml`, там где подстановка `${…:?}`.

| Переменная | Что это | Как получить |
|---|---|---|
| `DATABASE_URL` | managed PostgreSQL Timeweb: DNS-имя, credentials, БД, `sslmode=verify-full`, `sslrootcert=/run/certs/...` | `managed-env.mjs`, [MANAGED.md](../deploy/MANAGED.md) |
| `VALKEY_URL` | managed Redis/Valkey, username/password URI-encoded | `managed-env.mjs` из STAGE_/PROD_REDIS_* |
| `BOT_TOKEN` | токен бота из BotFather. У staging и прода **разные** боты (§13.3). Его используют бот и worker: задача `avatars.fetch` берёт фото профиля пользователя через Bot API (§5.4, §10) | BotFather |
| `TG_RELAY_SECRET` | секретный заголовок `X-Relay-Key` ретранслятора Bot API (§13.2). Его используют бот, worker (`avatars.fetch`) и шлюз алертов tg-alert-gw (мониторинг, ниже) | `openssl rand -hex 32`; равен `RELAY_KEY` в конфиге ретранслятора |
| `IMGPROXY_KEY`, `IMGPROXY_SALT` | подпись URL картинок; свои для каждого окружения | `openssl rand -hex 64` |
| `TIMEWEB_DNS_TOKEN` | токен API Timeweb Cloud **только с правами на DNS** (раздел «API и Terraform»): Caddy выпускает сертификаты через DNS-01 (`infra/caddy/Caddyfile.prod`) | панель Timeweb Cloud |
| `ADMIN_TOTP_KEY` | ключ шифрования TOTP-секретов админов (AES-256-GCM, §11). Без ключа API хранил бы секреты TOTP в БД открытым текстом, и дамп или бэкап БД выдал бы второй фактор, поэтому compose требует его (`${ADMIN_TOTP_KEY:?}`). Задать **до** создания первого админа. Если сменить ключ после этого, вход таких админов отвечает 500, пока каждому не выполнят `admin:create --reset` ([infra/deploy/README.md](../deploy/README.md), «Админка») | `openssl rand -hex 32` |

Обязательные при `PG_WAL_ARCHIVE=on` (так в `infra/deploy/<env>.env` по умолчанию). `docker compose config` без них проходит, но postgres не стартует: точка входа образа отказывается запускаться без архива WAL (`infra/backup/README.md`). Деплой после этого проверяет запись в архив (`tema-walg-check`).

| Переменная | Что это | Как получить |
|---|---|---|
| `WALG_S3_ACCESS_KEY_ID`, `WALG_S3_SECRET_ACCESS_KEY` | ключ S3 основного провайдера для бакета WAL-G (`WALG_S3_PREFIX`) и бакета дампов (`DUMP_PREFIX`) | у провайдера S3 в РФ, права только на эти бакеты |
| `WALG_LIBSODIUM_KEY` | ключ шифрования бэкапов WAL-G (§13.1), 64 hex-символа | `openssl rand -hex 32`; копия — в менеджере паролей, **не** в бакете: без ключа бэкапы не расшифровать |

Необязательные (пустое значение допустимо, пока нет сервиса):

| Переменная | Что это |
|---|---|
| `REGISTRY_USERNAME`, `REGISTRY_PASSWORD` | учётка registry **только на чтение**; если её нет, `docker login` на сервере делают руками |
| `IMGPROXY_S3_ACCESS_KEY_ID`, `IMGPROXY_S3_SECRET_ACCESS_KEY` | ключ S3 только на чтение бакета с оригиналами |
| `DUMP2_AWS_ACCESS_KEY_ID`, `DUMP2_AWS_SECRET_ACCESS_KEY` | ключ второго провайдера S3 для копии дампов (прод) |
| `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY` | магазин ЮKassa (§8.3, этап 5.2): staging — тестовый магазин (ключ `test_…`), прод — боевой (`live_…`). До запуска прода боевой магазин подключён к staging (решение заказчика 29.09.2026); при запуске ключи и URL уведомлений переносятся на прод, staging возвращается на тестовый. Личный кабинет ЮKassa → «Интеграция» → «Ключи API». Пусто — оплата картой выключена |
| `YOOKASSA_RETURN_URL` | куда ЮKassa вернёт после оплаты — чат с ботом окружения: `https://t.me/<username бота>`. Обязателен, если задан `YOOKASSA_SHOP_ID` |
| `YOOKASSA_VAT_CODE`, `YOOKASSA_PAYMENT_SUBJECT`, `YOOKASSA_PAYMENT_MODE` | параметры чека 54-ФЗ — **не секреты**, их место — `infra/deploy/<env>.env`: staging и прод — `YOOKASSA_VAT_CODE=8` (ИП на УСН с НДС 7 %, §19 п. 2). Без значения — `1` (без НДС), `service`, `full_payment`. Сюда не класть: значение из этого файла перекрыло бы `infra/deploy/<env>.env` (`deploy.sh` читает его позже) |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | ключ S3 с чтением/записью/удалением своего photo-бакета: stage `stage-korzina-photos`, prod `prod-korzina-photos`. API подписывает загрузки Uppy, worker обрабатывает фото и аватары (§5.4, §10, §11). Без него контейнеры стартуют, но загрузка фото в админке отвечает 500, а задачи изображений ждут в очереди |

Несекретные параметры бэкапов (бакеты, открытые ключи age `BACKUP_AGE_RECIPIENTS`) лежат в `infra/deploy/<env>.env`, подробности — в `infra/backup/README.md`. Закрытые ключи age для дампов в этот файл **не** кладём: они только в менеджере паролей, иначе взломанный сервер прочитал бы снятые дампы (§13.1).

Мониторинг (`infra/monitoring`). Нужны, когда он запускается на этом VPS: `deploy.sh monitoring up -d` берёт их из этого же файла и расшифровывает только в tmpfs ([infra/deploy/README.md](../deploy/README.md), «Мониторинг»). Контейнерам они попадают файлами `/run/secrets/*` (docker secrets из env). Профиль `agent` использует `PG_EXPORTER_URL` и `VALKEY_URL`, профиль `server` — остальные.

| Переменная | Что это | Как получить |
|---|---|---|
| `PG_EXPORTER_URL` | полный managed URL отдельной роли monitoring (`pg_monitor`) с TLS и CA | учётка/доступ в Timeweb, [MANAGED.md](../deploy/MANAGED.md) |
| `ALERT_TG_BOT_TOKEN` | токен бота, который шлёт алерты в чат админов (использует только tg-alert-gw) | BotFather. По умолчанию **отдельный бот алертов**, не `BOT_TOKEN` основного бота [уточнить у заказчика]: при утечке скомпрометирован только чат админов, лимиты отправки основного бота не тратятся ([infra/monitoring/README.md](../monitoring/README.md), «Секреты») |
| `GRAFANA_ADMIN_PASSWORD` | пароль администратора Grafana | `openssl rand -hex 24` |
| `GLITCHTIP_SECRET_KEY` | секретный ключ Django в GlitchTip | `openssl rand -hex 32` |
| `GLITCHTIP_DATABASE_URL` | отдельная managed БД GlitchTip, TLS/CA | отдельная БД/пользователь Timeweb |
| `GLITCHTIP_VALKEY_URL` | отдельное пространство Redis/Valkey GlitchTip | ACL/DB1, если разрешён SELECT |
| `GLITCHTIP_EMAIL_URL` | SMTP GlitchTip с логином и паролем в URL, если SMTP заведут [уточнить] | у почтового провайдера |

Мониторинг использует и общие секреты приложения: `VALKEY_URL` (redis-exporter) и `TG_RELAY_SECRET` — его подставляет шлюз tg-alert-gw в заголовок `X-Relay-Key`, отправляя алерты через ретранслятор (§13.2); у Alertmanager ни этого ключа, ни токена бота нет. Несекретные параметры мониторинга (`MONITORING_PROFILES`, `ALERT_TG_API_URL`, `ALERT_TG_CHAT_ID`, `SCRAPE_*`, `*_BIND`) — в `infra/deploy/<env>.env`. Если сервер мониторинга стоит на отдельной VM, на ней нет ни релиза приложения, ни ключа age окружения: ей нужен свой sops-файл со своим ключом (правило в `.sops.yaml` добавится вместе с VM) [уточнить раскладку], а запуск — через `sops exec-env <файл> '…'`, тоже без расшифрованного файла на диске.

Ключи ЮKassa, SMTP и прочие секреты следующих этапов добавляются сюда же, и вместе с ними — в `infra/compose.prod.yaml`.

## Ротация

- **Утёк или сменился ключ age:** сгенерировать новый (шаг 1), заменить публичный ключ в `.sops.yaml`, затем `SOPS_AGE_KEY_FILE=<старый ключ> scripts/secrets.sh rotate <env>`. Команда создаёт новый ключ данных и перешифровывает файл под получателей из `.sops.yaml`. Новый ключ положить на VPS. Старые релизы в `/opt/tema/<env>/releases/` зашифрованы старым ключом: пока они нужны для отката, храните в `/etc/tema/age.key` оба ключа (age-identity-файл допускает несколько строк `AGE-SECRET-KEY-…`).
- **Утёк сам секрет** (токен, пароль): ротация sops его не меняет. Секрет нужно перевыпустить у источника (BotFather, S3, …), заменить через `scripts/secrets.sh edit <env>` и выкатить деплоем.

## Правила

- Расшифрованные файлы не коммитим и не оставляем на диске. `.gitignore` ловит `.env` и `.env.*`, а CI проверяет, что всё в этом каталоге зашифровано (`scripts/secrets.sh check`).
- На сервере `deploy.sh` расшифровывает секреты только в tmpfs (`$XDG_RUNTIME_DIR` или `/dev/shm`) на время команды (деплой, `compose`, `monitoring`) и удаляет их после.
