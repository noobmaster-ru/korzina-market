#!/usr/bin/env bash
# Собирает каталог релиза для VPS (PLAN §13.3): то, что нужно deploy.sh на сервере.
# Используется в .github/workflows/deploy.yml; можно запускать и руками.
#
#   infra/deploy/bundle.sh <staging|prod> <git-sha> <каталог>
#
# Раскладка повторяет infra/, поэтому относительные пути compose.prod.yaml одинаково
# работают и в репозитории, и на сервере:
#   compose.prod.yaml, deploy/{deploy.sh,<env>.env}, imgproxy/{imgproxy.env,presets.conf},
#   nginx-imgcache/default.conf.template, monitoring/ (для `deploy.sh monitoring`),
#   secrets/<env>.env (sops), release.env
set -Eeuo pipefail

env_name="${1:-}"
sha="${2:-}"
out="${3:-}"

die() {
  printf 'bundle: %s\n' "$*" >&2
  exit 1
}

[[ "$env_name" == staging || "$env_name" == prod ]] || die 'окружение: staging или prod'
[[ "$sha" =~ ^[0-9a-f]{40}$ ]] || die 'нужен полный SHA коммита (он же тег образов)'
[[ -n "$out" ]] || die 'укажите каталог для релиза'

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"
cd "$ROOT"

secrets="infra/secrets/$env_name.env"
[[ -f "$secrets" ]] || die "нет $secrets — секреты окружения не заведены (infra/secrets/README.md)"
scripts/secrets.sh check >/dev/null || die 'в infra/secrets есть незашифрованные файлы'

# Тег postgres — хеш дерева infra/postgres в этом коммите (как в ci.yml).
postgres_tag="pg18-$(git rev-parse --short=12 "$sha:infra/postgres")" ||
  die "в $sha нет infra/postgres"

mkdir -p "$out"/{deploy,imgproxy,nginx-imgcache,secrets}
[[ -z "$(ls -A "$out/deploy")" ]] || die "$out уже не пуст"

cp infra/compose.prod.yaml "$out/"
cp infra/deploy/deploy.sh "infra/deploy/$env_name.env" "$out/deploy/"
cp infra/imgproxy/imgproxy.env infra/imgproxy/presets.conf "$out/imgproxy/"
cp infra/nginx-imgcache/default.conf.template "$out/nginx-imgcache/"
cp "$secrets" "$out/secrets/"
chmod 755 "$out/deploy/deploy.sh"

# Мониторинг (infra/monitoring) целиком: его compose монтирует конфиги из своего каталога.
# Только файлы под git — локальные .env и прочее неотслеживаемое в релиз не попадают.
git ls-files -z -- infra/monitoring | tar --null -T - -cf - | tar -xf - -C "$out" --strip-components=1
[[ -f "$out/monitoring/compose.yaml" ]] || die 'infra/monitoring/compose.yaml не под git'

cat >"$out/release.env" <<EOF
DEPLOY_ENV=$env_name
TAG=$sha
POSTGRES_TAG=$postgres_tag
BUILD_ID=${sha:0:12}
EOF

printf 'bundle: релиз %s для %s собран в %s\n' "${sha:0:12}" "$env_name" "$out" >&2
