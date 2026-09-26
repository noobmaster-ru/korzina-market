#!/bin/sh
# Точка входа образа caddy (infra/docker/Dockerfile).
#
# Хешированные ассеты Mini App копятся в томе /srv/assets между релизами: у клиента с
# открытым приложением старый index.html ссылается на чанки прошлой сборки (ленивые
# маршруты), и после деплоя они должны продолжать загружаться, а не отдавать 404.
# Файлы, которых нет в последних релизах дольше ASSETS_RETENTION_DAYS дней, удаляются.
set -eu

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

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
