#!/usr/bin/env bash
# Хост-обёртка резервного копирования (PLAN §13.4). Запускает tema-backup-<вид> в контейнере
# postgres и пишет метрики для textfile collector node_exporter. По ним работает алерт
# «бэкап не выполнен»: метрика обновляется даже тогда, когда контейнер не найден или упал.
#
#   tema-backup base   — WAL-G base backup + ретеншн;
#   tema-backup dump   — pg_dump | age → два бакета.
#
# Запускается systemd-таймерами (infra/backup/systemd), настройки — /etc/tema/backup.env.
set -euo pipefail

kind="${1:-}"
case "$kind" in
base | dump) ;;
*)
	echo "использование: $0 base|dump" >&2
	exit 2
	;;
esac

project="${TEMA_COMPOSE_PROJECT:-tema}"
service="${TEMA_PG_SERVICE:-postgres}"
textfile_dir="${NODE_EXPORTER_TEXTFILE_DIR:-/var/lib/node_exporter/textfile}"
lock_file="${TEMA_BACKUP_LOCK:-/run/lock/tema-backup.lock}"

# Контейнер ищем по меткам compose, а не через `docker compose exec`: так не нужен compose-файл
# с его переменными окружения, достаточно имени проекта.
container="${TEMA_PG_CONTAINER:-}"
if [[ -z $container ]]; then
	container=$(docker ps -q \
		--filter "label=com.docker.compose.project=${project}" \
		--filter "label=com.docker.compose.service=${service}" | head -n1)
fi

started=$(date +%s)
status=0
if [[ -z $container ]]; then
	echo "tema-backup: не найден запущенный контейнер ${project}/${service}" >&2
	status=1
else
	# base и dump не должны идти одновременно: второй дождётся первого.
	if command -v flock >/dev/null; then
		exec 9>"$lock_file"
		flock 9
	fi
	echo "tema-backup: ${kind} в контейнере ${container}"
	docker exec -u postgres "$container" "tema-backup-${kind}" || status=$?
fi
finished=$(date +%s)

prom="${textfile_dir}/tema_backup_${kind}.prom"
last_success=0
if [[ -r $prom ]]; then
	last_success=$(awk '/^tema_backup_last_success_timestamp_seconds/ { print $2 }' "$prom")
	last_success="${last_success:-0}"
fi
if [[ $status -eq 0 ]]; then
	last_success=$finished
	success=1
else
	success=0
fi

# Атомарная запись: node_exporter не должен прочитать недописанный файл.
mkdir -p "$textfile_dir"
tmp=$(mktemp "${textfile_dir}/.tema_backup_${kind}.XXXXXX")
cat >"$tmp" <<EOF
# HELP tema_backup_last_success_timestamp_seconds Время последнего успешного бэкапа, unix-секунды.
# TYPE tema_backup_last_success_timestamp_seconds gauge
tema_backup_last_success_timestamp_seconds{kind="${kind}"} ${last_success}
# HELP tema_backup_last_run_timestamp_seconds Время окончания последнего запуска бэкапа, unix-секунды.
# TYPE tema_backup_last_run_timestamp_seconds gauge
tema_backup_last_run_timestamp_seconds{kind="${kind}"} ${finished}
# HELP tema_backup_last_run_success Итог последнего запуска бэкапа: 1 — успех, 0 — ошибка.
# TYPE tema_backup_last_run_success gauge
tema_backup_last_run_success{kind="${kind}"} ${success}
# HELP tema_backup_last_duration_seconds Длительность последнего запуска бэкапа, секунды.
# TYPE tema_backup_last_duration_seconds gauge
tema_backup_last_duration_seconds{kind="${kind}"} $((finished - started))
EOF
chmod 0644 "$tmp"
mv -f "$tmp" "$prom"

if [[ $status -ne 0 ]]; then
	echo "tema-backup: ${kind} завершился с ошибкой (код ${status})" >&2
fi
exit "$status"
