#!/usr/bin/env bash
# Самотест резервного копирования без облака (PLAN §18 п.11 в миниатюре): собирает образ
# infra/postgres, поднимает «боевой» инстанс с архивом WAL-G в локальном томе, снимает base
# backup и зашифрованный дамп, затем восстанавливает PITR на отдельном инстансе и проверяет,
# что данные есть ровно до целевого времени. Шифрование то же, что в проде (libsodium, age).
#
#   infra/backup/selftest.sh            # нужен только Docker; всё временное удаляется в конце
#
# Хранилище — WALG_FILE_PREFIX вместо S3: отличается только транспорт, формат копий тот же.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
id="tema-bkp-selftest-$$"
image="${TEMA_PG_IMAGE:-tema-postgres:selftest}"
store="${id}-store"
workdir=$(mktemp -d)

cleanup() {
	docker rm -f "${id}-primary" "${id}-restore" "${id}-refuse" >/dev/null 2>&1 || true
	docker volume rm -f "${id}-pgdata" "${id}-restoredata" "$store" >/dev/null 2>&1 || true
	rm -rf "$workdir"
}
trap cleanup EXIT

step() { printf '\n==> %s\n' "$*"; }
fail() {
	printf 'FAIL: %s\n' "$*" >&2
	exit 1
}
psql_in() { # $1 — контейнер, $2 — SQL
	docker exec -u postgres "$1" psql -X -v ON_ERROR_STOP=1 -At -U tema -d tema -c "$2"
}
# Точка входа должна отказать сразу. Если из-за регрессии postgres всё-таки стартует, контейнер
# сам не завершится: ждём не дольше 30 с и падаем с FAIL, а не висим.
expect_refusal() { # $1 — что проверяем, $2 — ожидаемый текст ошибки, дальше — аргументы docker run
	local what=$1 want=$2 name="${id}-refuse" status=created code out
	shift 2
	docker rm -f "$name" >/dev/null 2>&1 || true
	docker run -d --name "$name" "$@" >/dev/null
	for _ in $(seq 1 30); do
		status=$(docker inspect -f '{{.State.Status}}' "$name")
		[[ $status == exited || $status == dead ]] && break
		sleep 1
	done
	code=$(docker inspect -f '{{.State.ExitCode}}' "$name")
	out=$(docker logs "$name" 2>&1)
	docker rm -f "$name" >/dev/null
	[[ $status == exited || $status == dead ]] || fail "${what}: postgres стартовал (контейнер работает дольше 30 с)"
	[[ $code != 0 ]] || fail "${what}: точка входа завершилась с кодом 0"
	[[ $out == *"$want"* ]] || fail "${what}: не то сообщение: ${out}"
}
wait_ready() { # $1 — контейнер
	for _ in $(seq 1 120); do
		if docker exec "$1" pg_isready -q -U tema -d tema 2>/dev/null; then return 0; fi
		sleep 1
	done
	docker logs "$1" | tail -50
	fail "$1 не поднялся"
}

step "сборка образа ${image}"
if [[ ${TEMA_SELFTEST_SKIP_BUILD:-0} != 1 ]]; then
	docker build -q -t "$image" "${here}/../postgres" >/dev/null
fi

step "ключи: libsodium (WAL-G) и age (дампы)"
libsodium_key=$(docker run --rm --entrypoint sh "$image" -c 'head -c 32 /dev/urandom | od -An -vtx1 | tr -d " \n"')
[[ ${#libsodium_key} -eq 64 ]] || fail "ключ libsodium не 32 байта"
docker run --rm --entrypoint age-keygen "$image" >"${workdir}/age.key" 2>/dev/null
age_recipient=$(awk '/public key:/ { print $4 }' "${workdir}/age.key")
[[ $age_recipient == age1* ]] || fail "не получили открытый ключ age"

step "точка входа: без ключа или адреса S3 postgres не стартует"
# Иначе archive_command падал бы на каждом сегменте, а WAL копились в pg_wal до заполнения диска.
s3_env=(-e POSTGRES_PASSWORD=selftest -e WALG_S3_PREFIX=s3://tema-pg-wal/selftest -e "WALG_LIBSODIUM_KEY=${libsodium_key}")
expect_refusal "без ключа S3" 'нет ключа S3' \
	"${s3_env[@]}" -e AWS_ENDPOINT=https://s3.example.invalid "$image"
expect_refusal "без AWS_ENDPOINT" 'нет AWS_ENDPOINT' \
	"${s3_env[@]}" -e AWS_ACCESS_KEY_ID=x -e AWS_SECRET_ACCESS_KEY=y "$image"

docker volume create "$store" >/dev/null
# Файловое хранилище WAL-G требует готовых каталогов; владелец — postgres (uid 70).
docker run --rm -v "${store}:/store" --entrypoint sh "$image" -c \
	'mkdir -p /store/wal-g /store/dumps /store/dumps-second && chown -R 70:70 /store'

common_env=(
	-e WALG_FILE_PREFIX=/store/wal-g
	-e "WALG_LIBSODIUM_KEY=${libsodium_key}"
)

step "боевой инстанс: архивация WAL включена"
docker run -d --name "${id}-primary" \
	-e POSTGRES_USER=tema -e POSTGRES_PASSWORD=selftest -e POSTGRES_DB=tema \
	-e PG_ARCHIVE_TIMEOUT=5 \
	-e "BACKUP_AGE_RECIPIENTS=${age_recipient}" \
	-e DUMP_PREFIX=/store/dumps -e DUMP2_PREFIX=/store/dumps-second \
	"${common_env[@]}" \
	-v "${id}-pgdata:/var/lib/postgresql" -v "${store}:/store" \
	"$image" >/dev/null
wait_ready "${id}-primary"
[[ $(psql_in "${id}-primary" 'SHOW archive_mode') == on ]] || fail "archive_mode не on"

step "tema-walg-check: запись в хранилище и сквозной archive_command (так его вызывает деплой)"
docker exec "${id}-primary" tema-walg-check || fail "tema-walg-check не прошёл на рабочем архиве"

psql_in "${id}-primary" "CREATE TABLE selftest (id int PRIMARY KEY, phase text NOT NULL)" >/dev/null
psql_in "${id}-primary" "INSERT INTO selftest SELECT g, 'before-backup' FROM generate_series(1, 1000) g" >/dev/null

step "base backup (tema-backup-base через хост-обёртку, метрики в textfile)"
TEMA_PG_CONTAINER="${id}-primary" NODE_EXPORTER_TEXTFILE_DIR="${workdir}/textfile" \
	TEMA_BACKUP_LOCK="${workdir}/lock" "${here}/tema-backup.sh" base
grep -q '^tema_backup_last_run_success{kind="base"} 1$' "${workdir}/textfile/tema_backup_base.prom" ||
	fail "метрика успеха base не записана"

psql_in "${id}-primary" "INSERT INTO selftest SELECT g, 'after-backup' FROM generate_series(1001, 1500) g" >/dev/null
sleep 1
target=$(psql_in "${id}-primary" "SELECT now()::text")
sleep 1
psql_in "${id}-primary" "INSERT INTO selftest SELECT g, 'after-target' FROM generate_series(1501, 1600) g" >/dev/null

step "принудительное переключение WAL и ожидание архивации"
last_wal=$(psql_in "${id}-primary" "SELECT pg_walfile_name(pg_switch_wal())")
for _ in $(seq 1 60); do
	archived=$(psql_in "${id}-primary" "SELECT coalesce(last_archived_wal, '') FROM pg_stat_archiver")
	[[ -n $archived && ! $archived < $last_wal ]] && break
	sleep 1
done
[[ -n $archived && ! $archived < $last_wal ]] || fail "WAL ${last_wal} не заархивирован (последний: ${archived})"
[[ $(psql_in "${id}-primary" "SELECT failed_count FROM pg_stat_archiver") == 0 ]] || fail "есть ошибки archive_command"
verify=$(docker exec -u postgres "${id}-primary" sh -c 'PGUSER=$POSTGRES_USER wal-g wal-verify integrity timeline --json' 2>/dev/null)
[[ $verify == *'"integrity":{"status":"OK"'* && $verify == *'"timeline":{"status":"OK"'* ]] ||
	fail "wal-verify: цепочка WAL не в порядке: ${verify}"

step "зашифрованный дамп (tema-backup-dump через хост-обёртку)"
TEMA_PG_CONTAINER="${id}-primary" NODE_EXPORTER_TEXTFILE_DIR="${workdir}/textfile" \
	TEMA_BACKUP_LOCK="${workdir}/lock" "${here}/tema-backup.sh" dump

step "проверка: в хранилище нет открытых данных"
if docker run --rm -v "${store}:/store:ro" --entrypoint sh "$image" -c \
	'grep -rl "before-backup" /store'; then
	fail "строка из таблицы найдена в хранилище в открытом виде"
fi

step "PITR на отдельный инстанс до ${target}"
docker run --rm "${common_env[@]}" -v "${id}-restoredata:/var/lib/postgresql" -v "${store}:/store:ro" \
	"$image" tema-pitr-prepare LATEST "$target"
docker run -d --name "${id}-restore" -e PG_WAL_ARCHIVE=off "${common_env[@]}" \
	-v "${id}-restoredata:/var/lib/postgresql" -v "${store}:/store:ro" \
	"$image" >/dev/null
wait_ready "${id}-restore"
for _ in $(seq 1 60); do
	state=$(psql_in "${id}-restore" "SELECT pg_get_wal_replay_pause_state()" 2>/dev/null || true)
	[[ $state == paused ]] && break
	sleep 1
done
[[ $state == paused ]] || fail "восстановление не встало на паузу в целевой точке (состояние: ${state})"
# Эти строки лога перечислены в RESTORE.md, шаг 5.
restore_log=$(docker logs "${id}-restore" 2>&1)
for line in 'starting point-in-time recovery to' 'restored log file' 'recovery stopping before commit' 'pausing at the end of recovery'; do
	[[ $restore_log == *"$line"* ]] || fail "в логе восстановления нет «${line}»"
done

got=$(psql_in "${id}-restore" "SELECT string_agg(phase || '=' || n, ',' ORDER BY phase) FROM (SELECT phase, count(*) n FROM selftest GROUP BY phase) s")
[[ $got == 'after-backup=500,before-backup=1000' ]] || fail "после PITR ожидали 1000+500 строк без after-target, получили: ${got}"
echo "данные на целевой момент: ${got}"

psql_in "${id}-restore" "SELECT pg_wal_replay_resume()" >/dev/null
for _ in $(seq 1 30); do
	[[ $(psql_in "${id}-restore" "SELECT pg_is_in_recovery()") == f ]] && break
	sleep 1
done
[[ $(psql_in "${id}-restore" "SELECT pg_is_in_recovery()") == f ]] || fail "инстанс не вышел из восстановления"
psql_in "${id}-restore" "INSERT INTO selftest VALUES (9999, 'restored-writable')" >/dev/null

step "дамп из второго хранилища: wal-g st get, age -d, pg_restore (как в RESTORE.md, раздел B)"
docker run --rm -v "${store}:/store:ro" --entrypoint sh "$image" -c 'ls /store/dumps/tema/*.dump.age' >/dev/null ||
	fail "нет дампа в основном хранилище"
dump_name=$(docker run --rm -v "${store}:/store:ro" --entrypoint sh "$image" -c \
	'cd /store/dumps-second && ls tema/*.dump.age | tail -n1')
[[ -n $dump_name ]] || fail "нет копии дампа во втором хранилище"
docker run --rm -v "${store}:/store:ro" -v "${workdir}:/out" -e WALG_FILE_PREFIX=/store/dumps-second "$image" \
	wal-g st get --no-decrypt --no-decompress "$dump_name" /out/db.dump.age
docker run --rm -v "${store}:/store:ro" -v "${workdir}:/out" -e WALG_FILE_PREFIX=/store/dumps-second "$image" \
	wal-g st get --no-decrypt --no-decompress "${dump_name%.dump.age}.globals.sql.age" /out/globals.sql.age
docker cp "${workdir}/age.key" "${id}-restore:/tmp/key.txt"
docker exec "${id}-restore" chown postgres /tmp/key.txt
docker exec -i -u postgres "${id}-restore" sh -c 'age -d -i /tmp/key.txt | psql -X -q -U tema -d postgres' \
	<"${workdir}/globals.sql.age" >/dev/null 2>&1
docker exec -u postgres "${id}-restore" psql -X -q -U tema -d tema -c 'CREATE DATABASE dumpcheck' >/dev/null
docker exec -i -u postgres "${id}-restore" sh -c \
	'age -d -i /tmp/key.txt | pg_restore -U tema -d dumpcheck --no-owner --exit-on-error' <"${workdir}/db.dump.age"
dumped=$(docker exec -u postgres "${id}-restore" psql -X -At -U tema -d dumpcheck -c 'SELECT count(*) FROM selftest')
[[ $dumped == 1600 ]] || fail "в дампе ожидали 1600 строк, получили ${dumped}"
echo "строк в восстановленном дампе: ${dumped}"

step "метрики textfile"
cat "${workdir}/textfile/"*.prom
# node_exporter читает каждый файл отдельно, поэтому и проверяем по одному.
if [[ -n ${TEMA_SELFTEST_PROMTOOL_IMAGE:-} ]]; then
	for f in "${workdir}/textfile/"*.prom; do
		docker run --rm -i --entrypoint promtool "$TEMA_SELFTEST_PROMTOOL_IMAGE" check metrics <"$f"
	done
fi

printf '\nOK: base backup, архив WAL, PITR до целевого времени и зашифрованный дамп восстанавливаются.\n'
