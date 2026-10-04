> Архивный ранбук для контейнерного PostgreSQL/WAL-G. С 03.10.2026 stage/prod переходят
> на managed PostgreSQL Timeweb; [новый порядок](../deploy/MANAGED.md). `install.sh`
> требует `--legacy-container` и не используется на новых VPS. Действующие старые таймеры
> и бэкапы сохранять до приёмки переноса; provider PITR/восстановление ещё не подтверждены.

> **Обновление 04.10.2026:** старый stage архив перенесён в `stage-korzina-pg-wal`/
> `stage-korzina-pg-dumps`, прежние timers/service замаскированы, контейнеры удалены без
> томов. На managed stage/prod работают отдельные ежедневные дампы;
> [действующий ранбук](managed/README.md). Этот документ ниже описывает исторический WAL-G.

# Резервное копирование PostgreSQL

Реализует PLAN §13.4 («Бэкапы») и требования §13.1 («Шифрование»), §15 (152-ФЗ: бэкапы только в РФ).
Порядок восстановления описан в [RESTORE.md](RESTORE.md).

## Схема

Бэкапы идут по двум независимым контурам. Если сломается один, данные поднимаются из другого.

| Контур | Что | Когда | Куда | Хранение | Шифрование |
|---|---|---|---|---|---|
| WAL-G | непрерывный архив WAL (`archive_command`) | каждые ≤ 60 с (`archive_timeout`) | S3 в РФ, бакет WAL-G | до самой старой из хранимых копий | libsodium, `WALG_LIBSODIUM_KEY` |
| WAL-G | base backup (`tema-backup-base`) | ежедневно, 03:15 МСК | тот же бакет | 14 последних полных копий, то есть PITR на 14 дней | то же |
| Дамп | `pg_dump` и роли, `pg_dumpall --globals-only` (`tema-backup-dump`) | ежедневно, 04:15 МСК | бакет с версионированием + копия у второго провайдера в РФ | правила жизненного цикла бакета, 30 дней [уточнить] | age, открытыми ключами |

Как это устроено:

- **Образ** [`infra/postgres/Dockerfile`](../postgres/Dockerfile) — это `postgres:18-alpine` плюс WAL-G v3.0.9 (версия и sha256 зафиксированы) и age.
  - Точка входа `tema-pg-entrypoint` добавляет к `postgres` флаги `wal_level=replica`, `archive_mode=on`, `archive_command=wal-g wal-push %p` и `archive_timeout`.
  - При `PG_WAL_ARCHIVE=on` контейнер не стартует, если настройки архива неполные:
    - не задано хранилище (`WALG_S3_PREFIX`);
    - для `s3://…` нет ключа S3 (`AWS_ACCESS_KEY_ID` и `AWS_SECRET_ACCESS_KEY`) или адреса провайдера (`AWS_ENDPOINT`). Без адреса WAL-G пошёл бы в AWS, а бэкапы хранятся только в РФ (§15);
    - нет ключа шифрования или он не 64 hex-символа.

    Иначе `archive_command` падал бы на каждом сегменте, а WAL копились бы в `pg_wal` до заполнения диска.
  - Точка входа не обращается к S3. Старт БД не должен зависеть от доступности хранилища: сбой S3 во время перезагрузки хоста уронил бы прод. Живую запись в архив проверяет `tema-walg-check` (ниже).
- **Скрипты внутри образа** (`infra/postgres/bin`):
  - `tema-backup-base` и `tema-backup-dump` снимают копии;
  - `tema-walg-check` проверяет, что архив действительно пишется. Он проверяет запись в хранилище (`wal-g st check write`), затем переключает сегмент WAL и ждёт его архивации. Так ловятся неверный ключ S3, бакет, права и ключ шифрования. Код выхода 0 или 1. Обе части укладываются в один общий срок `TEMA_WALG_CHECK_TIMEOUT` (60 с), а не в 60 с каждая. `deploy.sh` вызывает его сам: `deploy` — перед миграциями (при ошибке деплой останавливается), `infra` — после пересоздания postgres; срок там задаёт `WALG_CHECK_TIMEOUT`. Вручную: `current/deploy/deploy.sh compose exec -T postgres tema-walg-check`;
  - `tema-pitr-prepare` готовит восстановление.
- **Хост-обёртка** `tema-backup.sh` вызывается таймерами systemd. Она находит контейнер postgres по меткам compose, выполняет в нём `tema-backup-<вид>` и пишет метрики для node_exporter.
- **Сигнал «бэкап не выполнен»** (§13.4) — это метрики из textfile collector в файлах `tema_backup_<вид>.prom`:

  | Метрика | Значение |
  |---|---|
  | `tema_backup_last_success_timestamp_seconds{kind}` | время последнего успешного бэкапа |
  | `tema_backup_last_run_success{kind}` | итог последнего запуска: 1 или 0 |
  | `tema_backup_last_run_timestamp_seconds{kind}` | время последнего запуска |
  | `tema_backup_last_duration_seconds{kind}` | длительность последнего запуска |

  Черновики правил по этим метрикам лежат в [`infra/monitoring/prometheus/rules/tema.yml`](../monitoring/prometheus/rules/tema.yml), сами правила включаются на этапе 9.3.
- **Сигнал «архивация WAL не работает»** уже включён: алерт `WalArchiveFailing` по очереди архивации — возрасту самого старого сегмента, который ждёт `archive_command` (`pg_archive_ready_oldest_age_seconds`, своя выборка postgres-exporter, [`infra/monitoring/postgres-exporter/queries.yaml`](../monitoring/postgres-exporter/queries.yaml)). Срабатывает примерно через 15 минут стоящей очереди — и когда `archive_command` падает, и когда висит. Счётчики `pg_stat_archiver` для этого не годятся: при недоступном S3 одна попытка `wal-g wal-push` длится 16–22 минуты, и правило по ним мигало. Подробности — [infra/monitoring/README.md](../monitoring/README.md), «Алерты».

### Почему таймер systemd на хосте, а не sidecar с cron

1. **Метрика пишется и при аварии.** Если контейнер postgres упал или не найден, обёртка на хосте всё равно запишет `last_run_success=0`. Cron внутри sidecar в такой ситуации молчит, и остаётся ловить только «давно не было успеха».
2. **Запуск не теряется.** `Persistent=true` выполнит пропущенный из-за перезагрузки запуск сразу после старта хоста. В контейнерном cron так не бывает.
3. **Никаких лишних копий.** Копию снимает тот же контейнер и те же бинарники, что обслуживают кластер: WAL-G и `pg_dump` точно той же версии, что и сервер. Секреты, `PGDATA` и сокет уже на месте, отдельный контейнер не держит их второй экземпляр и не занимает память.
4. **Никаких обходов в контейнере.** Отпадают типичные проблемы cron в контейнерах: потерянное окружение и запуск от root.

Минус такого решения: юниты устанавливаются на хост один раз руками (`install.sh`) и не деплоятся вместе с `docker compose up`. Для одного VPS это приемлемо. Юниты меняются редко, а их код лежит в репозитории.

## Хранилища S3 в РФ

Провайдер: Selectel или Yandex Object Storage [уточнить] (PLAN §4). Нужны три бакета:

| Бакет (пример) | Провайдер | Версионирование | Правила жизненного цикла |
|---|---|---|---|
| `tema-pg-wal` | основной | не нужно: WAL-G сам удаляет старые копии | нет |
| `tema-pg-dumps` | основной | **включено** (§13.4) | текущие версии старше 30 дней и неактуальные версии старше 30 дней удалять [уточнить срок] |
| `tema-pg-dumps-2` | второй провайдер в РФ | включено | то же |

Параметры подключения:

| Провайдер | `AWS_ENDPOINT` | `AWS_REGION` |
|---|---|---|
| Selectel | `https://s3.ru-1.storage.selcloud.ru` | `ru-1` |
| Yandex | `https://storage.yandexcloud.net` | `ru-central1` |

Адреса и регионы сверить в панели провайдера [уточнить].

Ключи доступа:

- На каждый бакет — отдельный сервисный ключ с минимальными правами.
- Ключу для дампов удаление не нужно, если провайдер позволяет так ограничить права [уточнить].
- Для учебного восстановления — отдельный ключ только на чтение.

## Ключи шифрования (§13.1: «ключи вне VPS и вне бакета»)

- **`WALG_LIBSODIUM_KEY`** — симметричный ключ, 32 байта в hex. Генерация: `openssl rand -hex 32`.
  - WAL-G шифрует им на сервере, поэтому ключ есть на VPS: в sops-файле prod, откуда попадает в env контейнера.
  - Копия ключа **обязательно** хранится в менеджере паролей. В бакет ключ не попадает никогда.
  - Без ключа WAL-архив и base backup не расшифровать.
- **age** — асимметричное шифрование.
  - Пара ключей создаётся **не на VPS**: `age-keygen -o tema-backup.agekey`.
  - На сервер попадает только открытый ключ `age1…` через `BACKUP_AGE_RECIPIENTS`.
  - Закрытый ключ хранится только в менеджере паролей. Поэтому взломанный сервер не может прочитать уже снятые дампы.
  - Рекомендуется два получателя: основной и резервный ключ у разных людей [уточнить у заказчика, кто хранит].

## Переменные окружения контейнера postgres (staging/prod)

Это переменные, которые читает образ. Сервис `postgres` в [`infra/compose.prod.yaml`](../compose.prod.yaml) уже пробрасывает их: несекретные берёт из `infra/deploy/<env>.env`, секретные — из `infra/secrets/<env>.env` (sops). Руками в compose ничего добавлять не нужно. Имена в env-файлах отличаются от имён в контейнере:

- `AWS_ENDPOINT` и `AWS_REGION` берутся из `S3_ENDPOINT` и `S3_REGION`;
- `AWS_ACCESS_KEY_ID` и `AWS_SECRET_ACCESS_KEY` берутся из `WALG_S3_ACCESS_KEY_ID` и `WALG_S3_SECRET_ACCESS_KEY`.

Несекретные, в `infra/deploy/<env>.env`:

| Переменная | Назначение |
|---|---|
| `PG_WAL_ARCHIVE` | `on` по умолчанию. `off` — только для инстанса восстановления или временно, пока нет S3 |
| `WALG_S3_PREFIX` | `s3://tema-pg-wal/prod` |
| `S3_ENDPOINT`, `S3_REGION` | S3 основного провайдера (в контейнере — `AWS_ENDPOINT`, `AWS_REGION`). Ими же пользуется основной бакет дампов |
| `BACKUP_RETAIN_FULL` | `14` — сколько полных копий хранить |
| `BACKUP_AGE_RECIPIENTS` | открытые ключи age через запятую |
| `DUMP_PREFIX` | `s3://tema-pg-dumps/prod` |
| `DUMP2_PREFIX`, `DUMP2_AWS_ENDPOINT`, `DUMP2_AWS_REGION` | копия у второго провайдера. `DUMP2_PREFIX=off` — отключить, допустимо на staging |

## Секреты

Лежат в sops-файле окружения `infra/secrets/<env>.env` ([infra/secrets/README.md](../secrets/README.md)). При `PG_WAL_ARCHIVE=on` первые три **обязательны**: без них postgres не стартует.

| Переменная | Что это | Как получить |
|---|---|---|
| `WALG_S3_ACCESS_KEY_ID`, `WALG_S3_SECRET_ACCESS_KEY` | ключ S3 основного провайдера: бакет WAL-G и основной бакет дампов (в контейнере — `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) | сервисный ключ в панели провайдера, права — ниже |
| `WALG_LIBSODIUM_KEY` | ключ шифрования WAL-G, 64 hex-символа (в образе `WALG_LIBSODIUM_KEY_TRANSFORM=hex`). Вместо него можно `WALG_LIBSODIUM_KEY_PATH` — путь к файлу, например docker secret | `openssl rand -hex 32`; копия — в менеджере паролей |
| `DUMP2_AWS_ACCESS_KEY_ID`, `DUMP2_AWS_SECRET_ACCESS_KEY` | ключ второго провайдера для копии дампов. Нужен, если `DUMP2_PREFIX` не `off` (прод) | панель второго провайдера |

Закрытые ключи age в секреты сервера **не** кладутся: на сервере только открытые (`BACKUP_AGE_RECIPIENTS`), закрытые — в менеджере паролей (§13.1). Секреты мониторинга перечислены в [infra/monitoring/README.md](../monitoring/README.md), раздел «Секреты».

Значения по умолчанию, заданные в образе (в `compose.prod.yaml` не переопределяются):

- `PG_ARCHIVE_TIMEOUT=60` — принудительное переключение сегмента WAL не реже раза в минуту, это наш RPO;
- `WALG_COMPRESSION_METHOD=zstd`;
- `WALG_LIBSODIUM_KEY_TRANSFORM=hex`;
- `WALG_PREVENT_WAL_OVERWRITE=true` — вторая линия защиты от записи в чужой архив;
- `AWS_S3_FORCE_PATH_STYLE=true`.

## Установка на хост

Шаги:

1. **Образ и переменные.** Образ `tema-postgres` собирает CI: job `postgres-image` в `.github/workflows/ci.yml`, тег `pg18-<хеш дерева infra/postgres>`. Тег для релиза считает `infra/deploy/bundle.sh`, выкатывает `deploy.sh`. Сервис `postgres` в `infra/compose.prod.yaml` уже настроен, собирать образ на сервере не нужно. Если менялся только `infra/postgres`, обычный деплой postgres не пересоздаёт: `current/deploy/deploy.sh infra` в окно обслуживания. Задать переменные:
   - несекретные — в `infra/deploy/<env>.env` (таблица выше);
   - секретные — в `infra/secrets/<env>.env` (раздел «Секреты»).

   Сборка из `infra/postgres/` нужна только для `selftest.sh` и учебного восстановления.
2. **Проверка архива.** Первый деплой проверяет архив сам (`tema-walg-check` перед миграциями) и без работающего архива дальше не идёт. Вручную: `current/deploy/deploy.sh compose exec -T postgres tema-walg-check` должен закончиться строкой `OK, сегмент … в архиве`.
3. **Таймеры.** `infra/backup` не входит в релиз приложения, поэтому его копируют на хост из клона репозитория того же коммита:
   ```sh
   scp -r infra/backup <host>:/tmp/tema-backup
   ssh -t <host> 'sudo /tmp/tema-backup/install.sh && rm -rf /tmp/tema-backup'
   ```
   Скрипт:
   - кладёт обёртку в `/usr/local/sbin/tema-backup`;
   - кладёт юниты в `/etc/systemd/system`;
   - создаёт `/etc/tema/backup.env` из [`backup.env.example`](backup.env.example);
   - создаёт каталог textfile;
   - включает таймеры.
4. **Первая копия** — сразу, не дожидаясь ночи: `sudo systemctl start tema-backup@base.service tema-backup@dump.service`.

Команды для проверки:

```sh
systemctl list-timers 'tema-backup*'
journalctl -u 'tema-backup@*' --since today
cat /var/lib/node_exporter/textfile/tema_backup_*.prom
docker exec <контейнер postgres> tema-walg-check                            # архив пишется
docker exec -u postgres <контейнер postgres> wal-g backup-list --detail
docker exec -u postgres <контейнер postgres> sh -c 'PGUSER=$POSTGRES_USER wal-g wal-verify integrity timeline'  # цепочка WAL без дыр
```

## Самотест

[`selftest.sh`](selftest.sh) проверяет всю цепочку локально, без облака. Шаги:

1. Собирает образ и проверяет, что без ключа или адреса S3 postgres не стартует. Каждая такая проверка ждёт не дольше 30 с: если из-за регрессии postgres всё же стартует, самотест падает с `FAIL`, а не висит.
2. Поднимает инстанс с архивом WAL-G в томе (`WALG_FILE_PREFIX` вместо S3) и прогоняет на нём `tema-walg-check`.
3. Снимает копии через ту же хост-обёртку.
4. Восстанавливает PITR на отдельном инстансе до заданного времени и проверяет, что строки после этого времени не попали.
5. Расшифровывает дамп закрытым ключом age и восстанавливает его через `pg_restore`.

```sh
infra/backup/selftest.sh
# с проверкой формата метрик через promtool:
TEMA_SELFTEST_PROMTOOL_IMAGE=prom/prometheus:v3.15.0 infra/backup/selftest.sh
```

Самотест не заменяет учебное восстановление из настоящего S3 (§18 п.11): его порядок и журнал — в [RESTORE.md](RESTORE.md).
