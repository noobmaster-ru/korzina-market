# Восстановление PostgreSQL (runbook)

Здесь описано восстановление на момент времени (PITR) из WAL-G на **отдельный инстанс** (PLAN §18 п.11), восстановление из зашифрованного дампа и учебное восстановление раз в квартал (§13.4).
Как устроены бэкапы, описано в [README.md](README.md).

> Выполнять вдвоём: один действует, второй сверяет команды. Закрытый ключ age никогда не копировать на прод-VPS и в бакеты. После работы удалить все ключи с машины восстановления.

## Что нужно заранее

| Что | Где взять |
|---|---|
| Машина в РФ с Docker (≥ 24), **не** прод-VPS | для учений — staging-машина; при аварии — новый VPS или staging |
| Образ `tema-postgres` с той же мажорной версией PostgreSQL (18) | registry или `docker build -t tema-postgres infra/postgres` |
| Доступ к бакету WAL-G: `WALG_S3_PREFIX`, `AWS_ENDPOINT`, `AWS_REGION` и ключ S3 **только на чтение** | sops-файл окружения; ключ — в панели провайдера |
| `WALG_LIBSODIUM_KEY` | менеджер паролей |
| Для дампа: закрытый ключ age (`AGE-SECRET-KEY-…`) | менеджер паролей |

Ниже `<db>` и `<user>` — это `POSTGRES_DB` и `POSTGRES_USER` прод-окружения.

## A. PITR из WAL-G на отдельный инстанс

### 1. Выбрать точку восстановления

Нужен момент **до** ошибки: время `T` с часовым поясом, например `2026-09-26 14:30:00+03`.
Если нужно всё, что есть в архиве (потерян диск, логической порчи нет), `T` = `latest`.

### 2. Подготовить окружение

Создайте файл `restore.env` в домашнем каталоге и выставьте права `chmod 600 restore.env`:

```sh
WALG_S3_PREFIX=s3://tema-pg-wal/prod
AWS_ENDPOINT=https://s3.ru-1.storage.selcloud.ru
AWS_REGION=ru-1
AWS_ACCESS_KEY_ID=<ключ только на чтение>
AWS_SECRET_ACCESS_KEY=<секрет>
WALG_LIBSODIUM_KEY=<hex из менеджера паролей>
# Обязательно: восстановленный инстанс не должен писать WAL в архив прода.
PG_WAL_ARCHIVE=off
```

### 3. Выбрать копию

```sh
docker run --rm --env-file restore.env tema-postgres wal-g backup-list --detail
```

Берите **последнюю** копию, у которой `finish_time` раньше `T`. Если `T` позже последней копии или `T = latest`, используйте `LATEST`.

### 4. Развернуть копию в пустой том

```sh
docker volume create tema-restore-pgdata
docker run --rm --env-file restore.env -v tema-restore-pgdata:/var/lib/postgresql \
  tema-postgres tema-pitr-prepare <base_…|LATEST> '2026-09-26 14:30:00+03'
```

Что делает `tema-pitr-prepare`:

- выполняет `wal-g backup-fetch`;
- создаёт `recovery.signal`;
- дописывает в `postgresql.auto.conf`:
  - `restore_command = 'wal-g wal-fetch %f %p'`;
  - `recovery_target_time`;
  - `recovery_target_action = 'pause'`.

### 5. Запустить восстановление

```sh
docker run -d --name tema-restore --env-file restore.env \
  -v tema-restore-pgdata:/var/lib/postgresql -p 127.0.0.1:55432:5432 tema-postgres
docker logs -f tema-restore
```

В логе должно появиться:

- `starting point-in-time recovery to …`;
- `restored log file "…" from archive`;
- `recovery stopping before commit of transaction …`;
- `pausing at the end of recovery`.

Если задан `latest`, в конце будет `archive recovery complete`: сервер сразу откроется на запись.

### 6. Проверить данные (сервер в паузе, только чтение)

```sh
docker exec -it -u postgres tema-restore psql -U <user> -d <db>
```

```sql
SELECT pg_get_wal_replay_pause_state();   -- paused
SELECT pg_last_xact_replay_timestamp();   -- последняя проигранная транзакция, должна быть ≤ T
-- Контрольные запросы (по мере появления таблиц, PLAN §9):
SELECT count(*) FROM users;
SELECT max(created_at) FROM user_identities;
-- SELECT max(paid_at) FROM payments;  -- после этапа 5
```

Если точка **слишком ранняя**, можно пойти дальше, пока восстановление не завершено:

1. `docker stop tema-restore`.
2. Поправить `recovery_target_time` в `postgresql.auto.conf` тома на более позднее время.
3. `docker start tema-restore`.

Если точка **слишком поздняя**, назад отмотать нельзя: удалить том и начать с шага 4.

### 7. Завершить восстановление

```sql
SELECT pg_wal_replay_resume();   -- выход из паузы: промоут, сервер открывается на запись
SELECT pg_is_in_recovery();      -- f
```

После промоута кластер переходит на новую timeline.

### 8а. Учения: зафиксировать и убрать за собой

1. Записать результат в [журнал учений](#журнал-учений). Указать:
   - копию и `T`;
   - сколько заняли шаги 4–7 — это фактический RTO;
   - результаты контрольных запросов.
2. Удалить инстанс и файл окружения: `docker rm -f tema-restore && docker volume rm tema-restore-pgdata && shred -u restore.env`.
3. Отозвать временный ключ S3.

### 8б. Авария: вернуть данные в прод

Сначала выберите вариант:

- **Порча части данных:**
  - прод не трогаем;
  - нужные таблицы или строки переносим из восстановленного инстанса: `pg_dump -t …` или `COPY`;
  - перенос сверяем вдвоём.
- **Потеря кластера:** восстановленный инстанс становится продом. Порядок:
  1. Остановить `api`, `bot`, `worker` и старый `postgres`. **Старый том не удалять**, пока новый не проверен.
  2. Восстановить по шагам 2–7 прямо на прод-хосте в новый том. `restore.env` — с ключом S3 на запись.
  3. Подключить новый том к сервису `postgres` в `compose.prod.yaml`, убрать `PG_WAL_ARCHIVE=off` и запустить.
     - Новая timeline архивируется в тот же префикс. `WALG_PREVENT_WAL_OVERWRITE` не даст перезаписать старые сегменты.
     - Старый primary к этому моменту обязан быть остановлен: два кластера не должны писать в один архив.
  4. Сразу снять новую полную копию: `systemctl start tema-backup@base.service`.
  5. Запустить приложения. Проверить `/api/health` и бота.

## B. Восстановление из зашифрованного дампа

Нужно, если сломан контур WAL-G: потерян бакет, дыра в цепочке WAL или несовместимость версий.

### 1. Скачать дамп

Скачайте последний `<db>/<время>.dump.age` и `<db>/<время>.globals.sql.age` из основного бакета дампов или из копии у второго провайдера.

- Если последние объекты удалены или испорчены, возьмите предыдущую версию объекта: в бакетах включено версионирование.
- Скачать можно из панели провайдера, любым S3-клиентом или через WAL-G:

```sh
docker run --rm --env-file dump.env -v "$PWD:/out" tema-postgres \
  wal-g st get --no-decrypt --no-decompress <db>/<время>.dump.age /out/db.dump.age
# dump.env: WALG_S3_PREFIX=s3://tema-pg-dumps/prod (или бакет второго провайдера) + AWS_* этого бакета
```

### 2. Расшифровать и восстановить в пустой кластер

В образе `tema-postgres` уже есть age, `psql` и `pg_restore`. Закрытый ключ age положите в `key.txt` с правами `chmod 600`. После работы удалите файл и контейнер.

```sh
docker run -d --name tema-restore-dump -e PG_WAL_ARCHIVE=off \
  -e POSTGRES_USER=<user> -e POSTGRES_PASSWORD=<временный пароль> -e POSTGRES_DB=<db> tema-postgres
docker cp key.txt tema-restore-dump:/tmp/key.txt && docker exec tema-restore-dump chown postgres /tmp/key.txt

# Роли. Ошибка «role "<user>" already exists» ожидаема, остальные роли создадутся.
docker exec -i -u postgres tema-restore-dump sh -c 'age -d -i /tmp/key.txt | psql -U <user> -d postgres' < globals.sql.age
# Данные.
docker exec -i -u postgres tema-restore-dump sh -c \
  'age -d -i /tmp/key.txt | pg_restore -U <user> -d <db> --no-owner --exit-on-error' < db.dump.age

docker exec tema-restore-dump rm -f /tmp/key.txt && shred -u key.txt
```

Дамп снимается раз в сутки, поэтому потеря данных при таком восстановлении — **до суток**. Сверьте время дампа с инцидентом.

## Учебное восстановление (раз в квартал, §13.4; этап 7.3)

1. Выполнить раздел A на staging-машине. Время `T` — примерно час назад, чтобы проверить именно PITR, а не только копию.
2. Выполнить раздел B для последнего дампа из бакета **второго** провайдера.
3. Проверить целостность цепочки WAL на проде: `docker exec -u postgres <контейнер postgres> sh -c 'PGUSER=$POSTGRES_USER wal-g wal-verify integrity timeline'` (оба статуса должны быть `OK`).
4. Записать результат в журнал. Если что-то не сработало — завести задачу и исправить runbook.

Между учениями цепочку можно проверять локально: `infra/backup/selftest.sh` проходит те же шаги с локальным хранилищем.

## Журнал учений

| Дата | Кто | Копия и `T` | RTO (шаги 4–7) | Дамп у второго провайдера | Итог и замечания |
|---|---|---|---|---|---|
| — | — | — | — | — | первое учение — после создания бакетов и ключей на staging [уточнить дату] |
