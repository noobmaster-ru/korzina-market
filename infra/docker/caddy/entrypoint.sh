#!/bin/sh
# Точка входа образа caddy (infra/docker/Dockerfile).
#
# Хешированные ассеты Mini App копятся в томе /srv/assets между релизами: у клиента с
# открытым приложением старый index.html ссылается на чанки прошлой сборки (ленивые
# маршруты), и после деплоя они должны продолжать загружаться, а не отдавать 404.
# Файлы, которых нет в последних релизах дольше ASSETS_RETENTION_DAYS дней, удаляются.
set -eu
# Совместимость с диагностикой, где задан только APP_DOMAIN; Compose передаёт aliases явно.
export LANDING_HOSTS="${LANDING_HOSTS:-${APP_DOMAIN:?}}"
export APP_HOSTS="${APP_HOSTS:-app.${APP_DOMAIN}}"
export ADMIN_HOSTS="${ADMIN_HOSTS:-admin.${APP_DOMAIN}}"


src=/srv/app/assets
dst=/srv/assets
days="${ASSETS_RETENTION_DAYS:-30}"

# Пофайлово, а не `cp -R -n`: busybox с -n пропускает уже существующий каталог целиком.
if [ -d "$src" ]; then
  (cd "$src" && find . -type f) | while IFS= read -r f; do
    if [ -e "$dst/$f" ]; then
      # Имя с хешем = неизменяемое содержимое: не перезаписываем, только продлеваем срок.
      touch -c "$dst/$f"
    else
      mkdir -p "$(dirname "$dst/$f")"
      cp "$src/$f" "$dst/$f"
    fi
  done
fi
find "$dst" -type f -mtime "+$days" -delete

# ADMIN_IP_ALLOWLIST (§11) читают двое: admin API принимает адреса через пробел или запятую
# (apps/api/src/admin/config.ts), а `remote_ip` в Caddyfile.prod — только через пробел.
# `{$ADMIN_IP_ALLOWLIST}` подставляется при разборе конфига, и `1.2.3.4,5.6.7.8` сорвал бы
# provision всего http-приложения — легли бы все сайты, а не только админка. Поэтому приводим
# список к формату Caddy до запуска: запятые и переводы строк — в пробелы. Прочие ошибки
# формата deploy.sh ловит до выкатки (check_admin_allowlist).
if [ -n "${ADMIN_IP_ALLOWLIST:-}" ]; then
  ADMIN_IP_ALLOWLIST="$(printf '%s' "$ADMIN_IP_ALLOWLIST" | tr ',\t\r\n' '    ' | tr -s ' ' |
    sed 's/^ //; s/ $//')"
  export ADMIN_IP_ALLOWLIST
fi

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
