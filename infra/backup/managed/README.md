# Бэкапы managed PostgreSQL и перенос старого архива

Актуально на 04.10.2026. PostgreSQL/Valkey работают в managed Timeweb; на VPS не создаётся
сервис БД. Хост использует только `postgresql-client-18`, `age`, `sops` и `python3-boto3`.

## Действующие копии

| Окружение | Дампы | Расписание, МСК | Шифрование |
|---|---|---|---|
| Stage | `stage-korzina-pg-dumps/managed/stage/<UTC timestamp>/` | 04:15 + до 10 минут | отдельный off-host age-ключ stage |
| Prod | `prod-korzina-pg-dumps/managed/prod/<UTC timestamp>/` | 04:30 + до 10 минут | отдельный off-host age-ключ prod |

Скрипт читает SOPS JSON `/etc/korzina-backup/<stage|prod>.sops.json`, подключается по
TLS/verify-full с CA `/etc/korzina-backup/postgres-ca.crt`, снимает полный custom dump
всех схем и globals без паролей ролей. Данные БД идут по pipe в age; на диск сохраняется
только шифротекст. После загрузки каждый файл повторно скачивается и проверяется по SHA-256.
`manifest.json` создаётся последним, только после успешной проверки обоих файлов.
Бакеты приватные; versioning включён на обоих бакетах дампов. Автоматическое удаление
копий и второй провайдер пока не настроены, срок хранения не считается принятым.

Конфигурации в репозитории: `infra/secrets/staging.backup.json`, `prod.backup.json`.
Они зашифрованы SOPS-ключом соответствующего VPS. Ключи **содержимого дампов** отдельные:

- локально у владельца: `~/.config/korzina/backups/stage-20261004.agekey` и
  `~/.config/korzina/backups/prod-20261004.agekey`, каталог 0700, файлы 0600;
- на VPS и в S3 приватных частей этих ключей нет;
- владельцу нужно сохранить их в менеджере паролей/другом защищённом месте вне компьютера.

Первые служебные копии при настройке были зашифрованы существующими SOPS-ключами VPS.
Действующие расписания используют отдельные off-host ключи; последние копии обоих
окружений расшифрованы локальными ключами и восстановлены в изолированных тестовых БД.

## Установка и управление

Под root подготовить клиентские пакеты Ubuntu (не сервер PostgreSQL):

```sh
apt-get install --no-install-recommends postgresql-client-18 python3-boto3 age
# sops уже установлен при подготовке VPS.
infra/backup/managed/install.sh stage infra/secrets/staging.backup.json certs/stage_ca_postgres.crt
# На prod — prod/prod.backup.json/prod_ca_postgres.crt.
```

Установщик проверяет конфигурацию, устанавливает скрипт и units, делает ручную копию,
затем включает расписание. Он **не выключает** старые таймеры автоматически: миграция
и проверка архива — отдельный шаг. При смене реквизитов managed БД/S3 обновлять backup
SOPS-конфигурацию вместе с конфигурацией приложения; секреты в команды/логи не вставлять.

```sh
systemctl start korzina-backup@stage.service
systemctl show korzina-backup@stage.service -p Result -p ExecMainStatus
systemctl list-timers 'korzina-backup*'
journalctl -u korzina-backup@stage.service
```

Метрики `korzina_backup_*{environment,kind="dump"}` записываются атомарно в
`/var/lib/node_exporter/textfile/korzina_backup_<environment>.prom`, в том числе при ошибке;
предыдущий успешный timestamp сохраняется. Интеграция этих метрик с уведомлениями
мониторинга остаётся отдельной задачей; факт записи файла не означает отправку алерта.

Для восстановления скачать `database.dump.age` и `manifest.json` из одной завершённой
копии, сверить SHA-256 шифротекста с манифестом, затем:

```sh
# Только отдельная тестовая/новая БД, не действующая prod БД.
set -o pipefail
# PGPASSWORD/PGHOST/PGUSER/PGDATABASE задать безопасно в окружении клиента.
age --decrypt --identity ~/.config/korzina/backups/stage-20261004.agekey database.dump.age |
  pg_restore --exit-on-error --no-owner --no-acl --dbname "$PGDATABASE"
```

В оболочке включить `set -o pipefail`, чтобы ошибка age не терялась. Потребуются те же
расширения PostgreSQL, что в исходной БД. Globals сохраняются отдельно как справочник
ролей/прав: автоматически применять роли провайдера к managed-кластеру нельзя.

Проверки кода: `python3 -m unittest discover -s infra/backup/managed -p 'test_*.py'`,
`bash -n infra/backup/managed/install.sh`. Units проверены `systemd-analyze verify` на VPS.

## Исторический архив прежнего stage

Старые бакеты содержали **только stage**, исторических prod-копий в них не было.
Скопированы все текущие объекты и все обнаруженные версии, исходные данные не удалялись:

| Источник | Новое место | Объекты | Байты |
|---|---|---:|---:|
| `tema-pg-wal/staging-v2/` | `stage-korzina-pg-wal/staging-v2/` | 9157 | 308707339 |
| `tema-pg-dumps/staging/` | `stage-korzina-pg-dumps/staging/` | 20 | 33210762 |

Каждый объект проверен скачиванием источника и получателя и сравнением SHA-256;
финальные списки ключей/размеров совпали после остановки прежнего писателя.
Манифест переноса: `stage-korzina-pg-wal/migration-20261004/archive-transfer.json`;
серверные отчёты/снимки конфигурации: `/opt/tema/staging/backup-migration-20261004/`.

Симметричный WAL-G ключ и параметры старого кластера сохранены **вне бакета** в
`infra/secrets/legacy-staging-backup.json`, SOPS под отдельным off-host ключом stage.
Расшифровка этого файла: `SOPS_AGE_KEY_FILE=~/.config/korzina/backups/stage-20261004.agekey sops -d …`.
Приватный ключ старых `.dump.age` — прежний ключ владельца для получателя
`age1375m65ydq850n0u49lheqhvqysl3qnl62z2fkw5qxx33wl3vhfes5cddkt`;
его наличие/расшифровка старых дампов в этом переносе не проверялись. Новый ключ не
расшифрует исторические дампы, но сохранённый WAL-G ключ позволяет работать с base/WAL.

Образ перенесён в
`stage-korzina-registry.registry.twcstorage.ru/korzina/legacy-postgres:pg18-4e5689b3f81a`,
его digest совпадает с исходным: `sha256:3d049e03fde47d028463fc6cccf3f6c11623d921135f2ca3fe7fc7ecb739f0fd`.
Прежние контейнеры stage PostgreSQL/Valkey остановлены и удалены **без удаления томов**;
`tema-staging_pgdata`/`tema-staging_valkeydata` сохранены. Старые timers/service замаскированы,
wrapper/backup.env сохранены в `legacy-host-config/`. Оба previous-релиза также
проверены: новые registry/photo credentials и managed PG, stage previous SOPS очищен
от старых WALG keys; настройки отката не требуют старых ресурсов. Старые WAL-G credentials убраны
из действующего app SOPS; auth старого registry удалён из Docker config deploy.

## WAL/PITR managed-кластера

Перенесённый WAL — история **старой** БД. Он не является WAL действующей managed БД.
`prod-korzina-pg-wal` пока пуст: старого prod-архива не было. Клонировать туда stage-архив
под видом prod нельзя.

Обе managed-роли не superuser, не имеют replication и не могут SET archive_command;
физический WAL-G нельзя подключить заменой bucket в конфигурации клиента.
Timeweb API показывает включённые ежедневные физические snapshots с одной хранимой
копией. Дополнительно созданы свежие snapshots stage/prod
`105913365`/`105913369`, оба `done` (04.10.2026 МСК). Физическая копия восстанавливает состояние на момент snapshot; это не доказанный
PITR с произвольной точкой времени. Подтверждение PITR 7–14 дней/экспорта живого WAL,
ретеншн и учебное восстановление provider snapshots остаются открытыми.

Источники: [физические бэкапы Timeweb](https://timeweb.cloud/docs/dbaas/dbaas-manage/backup),
[PostgreSQL continuous archiving](https://www.postgresql.org/docs/current/continuous-archiving.html).
