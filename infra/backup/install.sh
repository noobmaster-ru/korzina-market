#!/usr/bin/env bash
# Установка таймеров резервного копирования на хост с PostgreSQL (staging/prod). Идемпотентно.
#   sudo infra/backup/install.sh
set -euo pipefail

# PLAN §13.1: действующие stage/prod используют managed БД. Архивный установщик
# применим только к явно выбранному старому локальному PostgreSQL.
[[ "${1:-}" == --legacy-container ]] || {
  echo 'Для managed Timeweb настройте бэкапы у провайдера; см. infra/deploy/MANAGED.md.' >&2
  exit 1
}

here=$(cd "$(dirname "$0")" && pwd)

install -m 0755 "${here}/tema-backup.sh" /usr/local/sbin/tema-backup
install -m 0644 "${here}/systemd/tema-backup@.service" \
	"${here}/systemd/tema-backup-base.timer" \
	"${here}/systemd/tema-backup-dump.timer" \
	/etc/systemd/system/

install -d -m 0755 /etc/tema
if [[ ! -e /etc/tema/backup.env ]]; then
	install -m 0644 "${here}/backup.env.example" /etc/tema/backup.env
fi

# shellcheck disable=SC1091
. /etc/tema/backup.env
install -d -m 0755 "${NODE_EXPORTER_TEXTFILE_DIR:-/var/lib/node_exporter/textfile}"

systemctl daemon-reload
systemctl enable --now tema-backup-base.timer tema-backup-dump.timer
systemctl list-timers 'tema-backup*'
