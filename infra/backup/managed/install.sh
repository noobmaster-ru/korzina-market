#!/usr/bin/env bash
# Управляемые БД остаются в Timeweb; устанавливаются только клиент и таймер дампа.
set -euo pipefail
umask 077
[[ ${EUID} -eq 0 ]] || { echo 'Запустите установщик под root' >&2; exit 2; }
environment="${1:-}"
config="${2:-}"
certificate="${3:-}"
case "$environment" in stage | prod) ;; *) echo 'Использование: install.sh stage|prod <config.sops.json> <postgres-ca.crt>' >&2; exit 2 ;; esac
[[ -r $config && -r $certificate ]] || { echo 'Нет SOPS-конфигурации или CA' >&2; exit 2; }
command -v sops >/dev/null
command -v age >/dev/null
command -v pg_dump >/dev/null
pg_dump --version | grep -q 'PostgreSQL) 18\.' || { echo 'Нужен postgresql-client-18' >&2; exit 2; }
python3 -c 'import boto3' >/dev/null
script_dir=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# Секреты не печатаются, проверка схемы проходит до установки.
SOPS_AGE_KEY_FILE=/etc/tema/age.key python3 - "$script_dir" "$config" "$environment" <<'PY'
import sys
sys.path.insert(0, sys.argv[1])
from backup import load_config
config = load_config(sys.argv[2])
if config['environment'] != sys.argv[3]:
    raise SystemExit('Окружение конфигурации не совпало')
PY
install -d -m 0700 /etc/korzina-backup
install -d -m 0755 /usr/local/lib/korzina-backup /var/lib/node_exporter/textfile
install -m 0600 "$config" "/etc/korzina-backup/$environment.sops.json"
install -m 0644 "$certificate" /etc/korzina-backup/postgres-ca.crt
install -m 0755 "$script_dir/backup.py" /usr/local/lib/korzina-backup/backup.py
install -m 0644 "$script_dir/korzina-backup@.service" /etc/systemd/system/
install -m 0644 "$script_dir/korzina-backup-$environment.timer" /etc/systemd/system/
systemctl daemon-reload
systemd-analyze verify /etc/systemd/system/korzina-backup@.service "/etc/systemd/system/korzina-backup-$environment.timer"
# Расписание включается только после успешной ручной копии.
systemctl start "korzina-backup@$environment.service"
systemctl enable --now "korzina-backup-$environment.timer"
