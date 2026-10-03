#!/usr/bin/env bash
# Деплой без registry: сборка образов прямо на сервере окружения и deploy.sh с PULL=0.
#
# Временная замена CI-деплоя (.github/workflows/deploy.yml), пока нет registry, доступного из РФ.
# Это отклонение от PLAN §13.3 («образы публикуются в registry»): с registry деплой снова идёт
# из CI, а этот скрипт остаётся запасным путём. Порядок на сервере тот же, что у CI: bundle.sh →
# deploy.sh (миграции, api-1, api-2, остальное, автооткат), отличается только источник образов.
#
#   REGISTRY=<stage-hostname/namespace> infra/deploy/manual-deploy.sh staging deploy@5.42.107.126 [опции ssh…]
# Prod — CI main; ручной повтор/откат через GitHub UI (решение 03.10.2026).
# Деплоится текущий HEAD; незакоммиченные изменения запрещены.
# BUILD_ON=<user@host> / BUILD_SSH_OPTS — необязательная отдельная машина сборки.
set -Eeuo pipefail

die() {
  printf 'manual-deploy: %s\n' "$*" >&2
  exit 1
}
log() { printf 'manual-deploy: %s\n' "$*" >&2; }

env_name="${1:-}"
target="${2:-}"
[[ "$env_name" == staging ]] || die 'только staging; prod — Actions → Deploy → Run workflow'
[[ -n "$target" ]] || die 'укажите user@host сервера'
shift 2
ssh_opts=(-o BatchMode=yes "$@")

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$ROOT"
if ! git diff --quiet || ! git diff --cached --quiet; then
  die 'есть незакоммиченные изменения: образы должны соответствовать коммиту'
fi
sha="$(git rev-parse HEAD)"
registry="${REGISTRY:-}"
[[ -n "$registry" ]] || die 'задайте REGISTRY — префикс stage-реестра'

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
infra/deploy/bundle.sh "$env_name" "$sha" "$tmp/release" "$registry"

base="/opt/tema/$env_name"
build="$base/build/$sha"
rel="$base/releases/$sha"
# Пути и теги подставляются на этой машине намеренно (SC2029): на сервере их нет.
# shellcheck disable=SC2029
remote() { ssh "${ssh_opts[@]}" "$target" "$@"; }

build_on="${BUILD_ON:-}"
read -r -a build_ssh_opts <<<"${BUILD_SSH_OPTS:-}"
# shellcheck disable=SC2029
builder() {
  # ${arr[@]+…}: пустой массив под set -u в bash 3.2 (macOS) иначе считается несвязанным.
  if [[ -n "$build_on" ]]; then
    ssh -o BatchMode=yes ${build_ssh_opts[@]+"${build_ssh_opts[@]}"} "$build_on" "$@"
  else
    remote "$@"
  fi
}
# На сборочном сервере — свой временный каталог, не трогающий его окружение.
[[ -z "$build_on" ]] || build="/tmp/tema-build/$env_name-$sha"

log "исходники ${sha:0:12} → ${build_on:-$target}:$build"
builder "rm -rf '$build' && mkdir -p '$build'"
git archive --format=tar "$sha" | builder "tar -x -C '$build'"

# Повторный запуск того же коммита: релиз пересобирается, если он не текущий.
log "релиз → $rel"
tar -C "$tmp/release" -cf - . | remote "set -e
  cur=\$(readlink -f '$base/current' 2>/dev/null || true)
  if [ \"\$cur\" = '$rel' ]; then echo 'manual-deploy: этот коммит уже выкачен (current)' >&2; exit 3; fi
  rm -rf '$rel' && mkdir -p '$rel' && tar -x -C '$rel'" || {
  rc=$?
  ((rc == 3)) && { builder "rm -rf '$build'"; exit 0; }
  exit "$rc"
}

images=("$registry/api:$sha" "$registry/bot:$sha" "$registry/worker:$sha" "$registry/caddy:$sha")
log "сборка образов на ${build_on:-целевом сервере} (несколько минут)"
builder "set -e
  cd '$build'
  export DOCKER_BUILDKIT=1
  for image in api bot worker caddy; do
    echo \"manual-deploy: образ \$image\" >&2
    docker build -q -f infra/docker/Dockerfile --target \"\$image\" --build-arg APP=\"\$image\" \
      --label org.opencontainers.image.revision='$sha' -t '$registry/'\"\$image\"':$sha' . >/dev/null
  done
  "

if [[ -n "$build_on" ]]; then
  ship=("${images[@]}")
  log "передача образов ${build_on} → ${target}"
  builder "docker save ${ship[*]} | gzip -1" | remote 'gunzip | docker load -q' >/dev/null
  # Со сборочного сервера убираем только теги: слои остаются в кэше сборки для следующего раза.
  builder "docker image rm ${ship[*]} >/dev/null; rm -rf '$build'"
fi

log 'деплой (PULL=0)'
remote "PULL=0 '$rel/deploy/deploy.sh' deploy"
[[ -n "$build_on" ]] || remote "rm -rf '$build'"
log "готово: ${sha:0:12} на $env_name"
