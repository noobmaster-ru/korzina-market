#!/usr/bin/env bash
# Деплой без registry: сборка образов прямо на сервере окружения и deploy.sh с PULL=0.
#
# Временная замена CI-деплоя (.github/workflows/deploy.yml), пока нет registry, доступного из РФ.
# Это отклонение от PLAN §13.3 («образы публикуются в registry»): с registry деплой снова идёт
# из CI, а этот скрипт остаётся запасным путём. Порядок на сервере тот же, что у CI: bundle.sh →
# deploy.sh (миграции, api-1, api-2, остальное, автооткат), отличается только источник образов.
#
#   infra/deploy/manual-deploy.sh <staging|prod> <user@host> [опции ssh…]
#
# Примеры (staging с этого Mac доступен только через прод — ProxyJump):
#   infra/deploy/manual-deploy.sh prod deploy@5.42.107.126
#   infra/deploy/manual-deploy.sh staging deploy@185.39.206.253 -J deploy@5.42.107.126
#
# Деплоится текущий HEAD; незакоммиченные изменения запрещены — образ должен соответствовать тегу.
set -Eeuo pipefail

die() {
  printf 'manual-deploy: %s\n' "$*" >&2
  exit 1
}
log() { printf 'manual-deploy: %s\n' "$*" >&2; }

env_name="${1:-}"
target="${2:-}"
[[ "$env_name" == staging || "$env_name" == prod ]] || die 'окружение: staging или prod'
[[ -n "$target" ]] || die 'укажите user@host сервера'
shift 2
ssh_opts=(-o BatchMode=yes "$@")

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$ROOT"
if ! git diff --quiet || ! git diff --cached --quiet; then
  die 'есть незакоммиченные изменения: образы должны соответствовать коммиту'
fi
sha="$(git rev-parse HEAD)"
registry="$(sed -n 's/^REGISTRY=//p' "infra/deploy/$env_name.env")"
[[ -n "$registry" ]] || die "в infra/deploy/$env_name.env нет REGISTRY"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
infra/deploy/bundle.sh "$env_name" "$sha" "$tmp/release"
postgres_tag="$(sed -n 's/^POSTGRES_TAG=//p' "$tmp/release/release.env")"

base="/opt/tema/$env_name"
build="$base/build/$sha"
rel="$base/releases/$sha"
# Пути и теги подставляются на этой машине намеренно (SC2029): на сервере их нет.
# shellcheck disable=SC2029
remote() { ssh "${ssh_opts[@]}" "$target" "$@"; }

log "исходники ${sha:0:12} → $target:$build"
remote "rm -rf '$build' && mkdir -p '$build'"
git archive --format=tar "$sha" | remote "tar -x -C '$build'"

# Повторный запуск того же коммита: релиз пересобирается, если он не текущий.
log "релиз → $rel"
tar -C "$tmp/release" -cf - . | remote "set -e
  cur=\$(readlink -f '$base/current' 2>/dev/null || true)
  if [ \"\$cur\" = '$rel' ]; then echo 'manual-deploy: этот коммит уже выкачен (current)' >&2; exit 3; fi
  rm -rf '$rel' && mkdir -p '$rel' && tar -x -C '$rel'" || {
  rc=$?
  ((rc == 3)) && { remote "rm -rf '$build'"; exit 0; }
  exit "$rc"
}

log 'сборка образов на сервере (несколько минут)'
remote "set -e
  cd '$build'
  export DOCKER_BUILDKIT=1
  for image in api bot worker caddy; do
    echo \"manual-deploy: образ \$image\" >&2
    docker build -q -f infra/docker/Dockerfile --target \"\$image\" --build-arg APP=\"\$image\" \
      --label org.opencontainers.image.revision='$sha' -t '$registry/'\"\$image\"':$sha' . >/dev/null
  done
  if ! docker image inspect '$registry/postgres:$postgres_tag' >/dev/null 2>&1; then
    echo 'manual-deploy: образ postgres' >&2
    docker build -q -t '$registry/postgres:$postgres_tag' infra/postgres >/dev/null
  fi"

log 'деплой (PULL=0)'
remote "PULL=0 '$rel/deploy/deploy.sh' deploy"
remote "rm -rf '$build'"
log "готово: ${sha:0:12} на $env_name"
