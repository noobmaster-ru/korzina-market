#!/usr/bin/env bash
# Деплой прода и staging на VPS в РФ (PLAN §13.1, §13.3). Запускается по SSH из CI
# (.github/workflows/deploy.yml) или руками на сервере. Подробности — infra/deploy/README.md.
#
# Раскладка на сервере, BASE = /opt/tema/<env> (владелец — пользователь деплоя):
#   BASE/releases/<TAG>/   копия нужной части infra/ релиза: compose.prod.yaml, deploy/,
#                          imgproxy/, nginx-imgcache/, monitoring/, secrets/<env>.env (sops)
#                          и release.env
#   BASE/current           симлинк на работающий релиз
#   BASE/previous          симлинк на предыдущий (цель отката)
# Ключ age лежит только на сервере (§13.3): SOPS_AGE_KEY_FILE, по умолчанию /etc/tema/age.key.
#
# Команды:
#   deploy        развернуть релиз, в каталоге которого лежит скрипт: проверка архива WAL-G →
#                 миграции → api-1 → api-2 → остальные сервисы; при сбое — откат на current
#   rollback      вернуть BASE/previous (без миграций: схема меняется по expand/contract)
#   infra         пересоздать postgres и valkey, если изменились их образ или настройки
#                 (короткий простой БД — только в окно обслуживания), затем проверить архив WAL-G
#   status        docker compose ps
#   compose …     любая команда docker compose в окружении текущего релиза
#   monitoring …  docker compose мониторинга (infra/monitoring) из текущего релиза с его
#                 секретами из sops, например: monitoring up -d; monitoring ps. Проект —
#                 tema-monitoring-<env>; запуск рядом с мониторингом другого проекта
#                 (dev: tema-monitoring) скрипт отклоняет
# Переменные:
#   PULL=0          не скачивать образы: они уже загружены на сервер (docker load), например
#                   когда registry недоступен
#   WAIT_TIMEOUT    сколько ждать healthy при выкатке, с (180)
#   API_SETTLE_S    пауза между репликами API, с (6): больше health_interval Caddy
#   SETTLE_S        сколько сервисы должны оставаться здоровыми после выкатки, с (10)
#   KEEP_RELEASES   сколько старых релизов хранить кроме current и previous (5)
#   WALG_CHECK      block (по умолчанию) — деплой не идёт дальше, если архив WAL-G не пишется;
#                   warn — только предупредить (S3 недоступен, а выкатить исправление нужно)
#   WALG_CHECK_TIMEOUT  общий срок tema-walg-check внутри postgres, с (60)
set -Eeuo pipefail

readonly STATEFUL=(postgres valkey)
readonly API_REPLICAS=(api-1 api-2)
readonly OTHER_SERVICES=(imgproxy imgcache worker bot caddy)
readonly WAIT_TIMEOUT="${WAIT_TIMEOUT:-180}"
readonly API_SETTLE_S="${API_SETTLE_S:-6}"
readonly SETTLE_S="${SETTLE_S:-10}"
readonly KEEP_RELEASES="${KEEP_RELEASES:-5}"
readonly PULL="${PULL:-1}"
readonly WALG_CHECK="${WALG_CHECK:-block}"
readonly WALG_CHECK_TIMEOUT="${WALG_CHECK_TIMEOUT:-60}"
# roll_out: сбой до первого изменения работающего релиза — откатывать нечего.
readonly ROLL_OUT_NOT_STARTED=3
export SOPS_AGE_KEY_FILE="${SOPS_AGE_KEY_FILE:-/etc/tema/age.key}"

SCRIPT_REL="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
BASE="$(dirname "$(dirname "$SCRIPT_REL")")"
TMP_FILES=()

log() { printf '%s [deploy] %s\n' "$(date -u +%FT%TZ)" "$*" >&2; }
die() {
  log "ОШИБКА: $*"
  exit 1
}

cleanup() {
  # Расшифрованные секреты живут только на время работы скрипта.
  local f
  for f in ${TMP_FILES[@]+"${TMP_FILES[@]}"}; do rm -f -- "$f"; done
}
trap cleanup EXIT

# Одна операция на окружение за раз. Скрипт пишет прямо в BASE (блокировка, симлинки
# current/previous), поэтому BASE должен принадлежать пользователю деплоя.
lock_env() {
  [[ -w "$BASE" ]] ||
    die "нет прав на запись в $BASE: владелец должен быть пользователь деплоя (infra/deploy/README.md, «Подготовка сервера», шаг 3)"
  exec 9>"$BASE/.deploy.lock"
  flock -n 9 || die 'деплой этого окружения уже идёт'
}

# Значение ключа из dotenv-файла (последнее присваивание). Файл не исполняется: в
# секретах могут быть любые символы.
env_get() {
  local key="$1" file="$2"
  sed -n "s/^${key}=//p" "$file" | tail -n 1
}

release_env() { env_get DEPLOY_ENV "$1/release.env"; }

# Расшифровывает секреты релиза в tmpfs (не на диск) и кладёт путь в SECRETS.
# Вызывать напрямую, не через $(…): иначе файл не попадёт в TMP_FILES и не удалится.
decrypt_secrets() {
  local src="$REL/secrets/$ENV_NAME.env" dir
  [[ -f "$src" ]] || die "нет файла секретов $src"
  [[ -r "$SOPS_AGE_KEY_FILE" ]] || die "нет доступа к ключу age $SOPS_AGE_KEY_FILE"
  dir="${XDG_RUNTIME_DIR:-/dev/shm}"
  [[ -d "$dir" && -w "$dir" ]] || die "нет tmpfs для секретов ($dir)"
  SECRETS="$(umask 077 && mktemp "$dir/tema-$ENV_NAME-secrets.XXXXXX")"
  TMP_FILES+=("$SECRETS")
  sops decrypt --input-type dotenv --output-type dotenv "$src" >"$SECRETS" ||
    die "не удалось расшифровать $src"
}

# docker compose в окружении релиза: config → secrets → release (последний перекрывает).
# Требует, чтобы вызывающий задал REL, ENV_NAME, SECRETS. compose_argv кладёт команду в массив
# COMPOSE_ARGV вызывающего (local -a COMPOSE_ARGV) — для запуска под timeout.
compose_argv() {
  COMPOSE_ARGV=(
    docker compose
    -p "tema-$ENV_NAME"
    --project-directory "$REL"
    -f "$REL/compose.prod.yaml"
    --env-file "$REL/deploy/$ENV_NAME.env"
    --env-file "$SECRETS"
    --env-file "$REL/release.env"
  )
}
compose() {
  local -a COMPOSE_ARGV
  compose_argv
  "${COMPOSE_ARGV[@]}" "$@"
}

# Живая проверка архива WAL-G (infra/postgres/bin/tema-walg-check, §13.4): запись в S3 и
# сквозной archive_command. Точка входа postgres проверяет только полноту настроек, поэтому
# неверный ключ S3, бакет или права иначе всплыли бы лишь алертом WalArchiveFailing — после
# миграций, без точки PITR до них. При PG_WAL_ARCHIVE=off скрипт сам возвращает 0.
# Скрипт укладывается в WALG_CHECK_TIMEOUT (один общий срок на обе проверки); внешний timeout
# с запасом на docker exec — страховка от зависшего exec или psql.
# Проверяется в начале deploy и infra, до pull и пересоздания: опечатка в WALG_CHECK иначе
# всплыла бы уже после изменений с вводящим в заблуждение текстом.
walg_check_validate() {
  [[ "$WALG_CHECK" == block || "$WALG_CHECK" == warn ]] ||
    die "WALG_CHECK — block или warn, получено «$WALG_CHECK»"
  if ! [[ "$WALG_CHECK_TIMEOUT" =~ ^[1-9][0-9]*$ ]] || ((WALG_CHECK_TIMEOUT < 5)); then
    die "WALG_CHECK_TIMEOUT — целое число секунд не меньше 5, получено «$WALG_CHECK_TIMEOUT»"
  fi
}

walg_check() {
  local rc=0
  local -a COMPOSE_ARGV
  walg_check_validate
  compose_argv
  log "проверка архива WAL-G (tema-walg-check, до ${WALG_CHECK_TIMEOUT} с)"
  timeout --kill-after=10 "$((WALG_CHECK_TIMEOUT + 30))" \
    "${COMPOSE_ARGV[@]}" exec -T -e "TEMA_WALG_CHECK_TIMEOUT=$WALG_CHECK_TIMEOUT" postgres tema-walg-check ||
    rc=$?
  ((rc == 0)) && return 0
  ((rc == 124 || rc == 137)) && log "tema-walg-check не завершился за $((WALG_CHECK_TIMEOUT + 30)) с"
  log "ОШИБКА: архив WAL-G не пишется (причина — в выводе tema-walg-check выше). Проверьте" \
    "WALG_S3_ACCESS_KEY_ID, WALG_S3_SECRET_ACCESS_KEY и WALG_LIBSODIUM_KEY в секретах окружения," \
    "WALG_S3_PREFIX и S3_ENDPOINT в deploy/$ENV_NAME.env, доступность S3 и права ключа на бакет" \
    "(infra/backup/README.md). Повтор: current/deploy/deploy.sh compose exec -T postgres tema-walg-check"
  if [[ "$WALG_CHECK" == warn ]]; then
    log 'ВНИМАНИЕ: WALG_CHECK=warn — продолжаем без работающего архива WAL: PITR недоступен до исправления'
    return 0
  fi
  return 1
}

# Имя compose-проекта мониторинга — своё у каждого окружения (-p перекрывает name: в
# infra/monitoring/compose.yaml, где по умолчанию tema-monitoring — dev). С общим именем
# `monitoring up -d` staging на машине, общей с dev (§19 п. 1), молча пересоздал бы мониторинг dev
# на сеть staging, а его тома (Prometheus, Grafana, Loki) достались бы staging.
monitoring_project() { printf 'tema-monitoring-%s' "$ENV_NAME"; }

# Мониторинг другого проекта на этом хосте (dev или соседнего окружения). Два экземпляра не
# уживаются: одинаковые порты на хосте (9090, 9093, 3100, 3001, 8000, экспортеры), а agent-часть
# и так видит весь хост. Какой мониторинг держим на общей машине dev+staging — [уточнить];
# до решения — явный отказ вместо конфликта портов посреди `up`. Проекты живых проверок
# check.sh (tema-monitoring-check-*) порты не публикуют и не мешают.
monitoring_refuse_foreign() {
  local own others
  own="$(monitoring_project)"
  others="$(docker ps --format '{{.Label "com.docker.compose.project"}}' |
    grep -E '^tema-monitoring' | grep -vxF "$own" | grep -v '^tema-monitoring-check-' | sort -u || true)"
  [[ -z "$others" ]] ||
    die "на хосте уже работает мониторинг другого проекта: $(echo "$others" | paste -sd, -)." \
      "Два мониторинга на одной машине не уживаются (порты на хосте). Остановите тот:" \
      "docker compose -p <проект> stop (данные в томах сохранятся) — или оставьте его, а этот не запускайте." \
      "Какой мониторинг держим на общей машине dev+staging — [уточнить] (infra/monitoring/README.md)"
}

# docker compose мониторинга (копия infra/monitoring в релизе) с теми же env-файлами, что у
# приложения: секреты мониторинга лежат в sops-файле окружения (infra/secrets/README.md) и,
# как и секреты приложения, расшифровываются только в tmpfs. Сеть приложения —
# tema-<env>_default, профили — MONITORING_PROFILES из deploy/<env>.env.
monitoring_compose() {
  local file="$REL/monitoring/compose.yaml" cfg="$REL/deploy/$ENV_NAME.env" profiles network
  [[ -f "$file" ]] || die "в релизе нет monitoring/compose.yaml — выкатите релиз новее"
  profiles="$(env_get MONITORING_PROFILES "$cfg")"
  network="$(env_get APP_NETWORK "$cfg")"
  # Команда compose может идти после глобальных флагов (--profile agent up -d), поэтому
  # смотрим все аргументы, а не только первый.
  local arg
  for arg in "$@"; do
    case "$arg" in
    up | start | restart | create | run)
      monitoring_refuse_foreign
      break
      ;;
    esac
  done
  COMPOSE_PROFILES="${COMPOSE_PROFILES:-${profiles:-agent,server}}" \
    APP_NETWORK="${network:-tema-${ENV_NAME}_default}" \
    docker compose \
    -p "$(monitoring_project)" \
    --project-directory "$REL/monitoring" \
    -f "$file" \
    --env-file "$cfg" \
    --env-file "$SECRETS" \
    "$@"
}

# IPv4 → число; ip_in_cidr <адрес> <сеть/маска>.
ip4_int() {
  local IFS=. a b c d
  read -r a b c d <<<"$1"
  echo $(((a << 24) | (b << 16) | (c << 8) | d))
}
ip_in_cidr() {
  local ip net bits mask
  ip="$(ip4_int "$1")"
  net="$(ip4_int "${2%/*}")"
  bits="${2#*/}"
  mask=$((bits == 0 ? 0 : (0xFFFFFFFF << (32 - bits)) & 0xFFFFFFFF))
  (((ip & mask) == (net & mask)))
}

# CADDY_IP — статический адрес Caddy (ему одному API доверяет X-Forwarded-For). Он должен
# лежать в DOCKER_SUBNET, но вне DOCKER_IP_RANGE, откуда Docker раздаёт динамические адреса:
# иначе после перезагрузки хоста его займёт другой контейнер, и Caddy не стартует
# (compose.prod.yaml, networks). Значения по умолчанию — как в compose.prod.yaml.
check_network() {
  local cfg="$REL/deploy/$ENV_NAME.env" subnet range ip v
  local -r ip_re='^([0-9]{1,3}\.){3}[0-9]{1,3}$' cidr_re='^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$'
  subnet="$(env_get DOCKER_SUBNET "$cfg")" && subnet="${subnet:-172.30.0.0/24}"
  range="$(env_get DOCKER_IP_RANGE "$cfg")" && range="${range:-172.30.0.128/25}"
  ip="$(env_get CADDY_IP "$cfg")" && ip="${ip:-172.30.0.10}"
  for v in "$subnet" "$range"; do
    [[ "$v" =~ $cidr_re ]] || die "некорректная подсеть «$v» в deploy/$ENV_NAME.env"
  done
  [[ "$ip" =~ $ip_re ]] || die "некорректный CADDY_IP «$ip» в deploy/$ENV_NAME.env"
  ip_in_cidr "$ip" "$subnet" || die "CADDY_IP $ip вне DOCKER_SUBNET $subnet"
  ! ip_in_cidr "$ip" "$range" ||
    die "CADDY_IP $ip внутри DOCKER_IP_RANGE $range: адрес может занять другой контейнер"
}

# IPv4 без ведущих нулей: их не принимают ни Caddy (Go netip), ни Node (net.isIP).
is_ipv4() {
  local octet
  [[ "$1" =~ ^(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})\.(0|[1-9][0-9]{0,2})$ ]] ||
    return 1
  for octet in "${BASH_REMATCH[@]:1}"; do
    ((octet <= 255)) || return 1
  done
}

# Число групп IPv6 в части адреса по одну сторону от «::» (печатает; пустая часть — 0).
ipv6_groups() {
  local part="$1" group n=0
  local -a groups
  [[ -n "$part" ]] || {
    echo 0
    return 0
  }
  [[ "$part" != :* && "$part" != *: && "$part" != *::* ]] || return 1
  IFS=':' read -r -a groups <<<"$part"
  for group in "${groups[@]}"; do
    [[ "$group" =~ ^[0-9A-Fa-f]{1,4}$ ]] || return 1
    n=$((n + 1))
  done
  echo "$n"
}

# IPv6 как у Go netip.ParseAddr: 8 групп по 1–4 hex, не больше одного «::» (заменяет одну или
# больше нулевых групп), последние две группы можно записать как IPv4. Зону (%eth0) не
# принимаем: с префиксом её отвергает Caddy, а link-local адрес в allowlist публичного сайта
# смысла не имеет.
is_ipv6() {
  local addr="$1" head tail n_head n_tail
  [[ "$addr" == *:* && "$addr" =~ ^[0-9A-Fa-f:.]+$ ]] || return 1
  if [[ "$addr" == *.* ]]; then
    is_ipv4 "${addr##*:}" || return 1
    addr="${addr%:*}:0:0"
  fi
  [[ "$addr" != *:::* ]] || return 1
  if [[ "$addr" == *::* ]]; then
    head="${addr%%::*}" tail="${addr#*::}"
    [[ "$tail" != *::* ]] || return 1
    n_head="$(ipv6_groups "$head")" && n_tail="$(ipv6_groups "$tail")" || return 1
    ((n_head + n_tail <= 7))
  else
    n_head="$(ipv6_groups "$addr")" || return 1
    ((n_head == 8))
  fi
}

# ADMIN_IP_ALLOWLIST (§11) — IP или CIDR через пробел. Запятая тоже допустима: admin API её
# принимает, а для Caddy её заменяет пробелом точка входа образа (infra/docker/caddy/entrypoint.sh).
# Ошибка формата не даёт стартовать API и роняет Caddy целиком — все сайты, а не только
# админку, — поэтому значение проверяется до любых изменений, по тем же правилам, что у Caddy
# (Go netip) и API (apps/api/src/admin/config.ts, isCidr): IPv4 без ведущих нулей, IPv6 без
# зоны, префикс 1…32 или 1…128 без ведущих нулей. /0 не принимаем, как и API: это «все
# адреса» — тогда allowlist просто не задают.
check_admin_allowlist() {
  local file where value entry addr bits max
  local -a entries
  for file in "$REL/deploy/$ENV_NAME.env" "$SECRETS"; do
    where="deploy/$ENV_NAME.env"
    [[ "$file" == "$SECRETS" ]] && where="секретах окружения"
    # Как docker compose (dotenv): допускаются `export ` и пробелы вокруг «=»; последнее
    # присваивание побеждает.
    value="$(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?ADMIN_IP_ALLOWLIST[[:space:]]*=[[:space:]]*//p' \
      "$file" | tail -n 1)"
    # Кавычки вокруг значения снимаются (после них допустим « #комментарий»), у значения без
    # кавычек « #…» — комментарий.
    if [[ "$value" =~ ^\"([^\"]*)\"[[:space:]]*(#.*)?$ || "$value" =~ ^\'([^\']*)\'[[:space:]]*(#.*)?$ ]]; then
      value="${BASH_REMATCH[1]}"
    else
      value="${value%%[[:space:]]#*}"
    fi
    IFS=$', \t\r' read -r -a entries <<<"$value"
    for entry in ${entries[@]+"${entries[@]}"}; do
      [[ -n "$entry" ]] || continue
      addr="${entry%/*}" max=0
      if is_ipv4 "$addr"; then
        max=32
      elif is_ipv6 "$addr"; then
        max=128
      fi
      if ((max > 0)) && [[ "$entry" == */* ]]; then
        bits="${entry#*/}"
        [[ "$bits" =~ ^[1-9][0-9]{0,2}$ ]] && ((bits <= max)) || max=0
      fi
      ((max > 0)) ||
        die "ADMIN_IP_ALLOWLIST в $where: «$entry» — не IP и не CIDR. Формат: IP или CIDR через" \
          "пробел, без /0 (infra/deploy/README.md, «Админка»)"
    done
  done
}

# Готовит окружение релиза: REL, ENV_NAME, SECRETS, вход в registry.
use_release() {
  [[ -n "$1" && -d "$1" ]] || die "нет релиза «$1» (первый деплой ещё не выполнен?)"
  REL="$(cd "$1" && pwd -P)"
  [[ -f "$REL/release.env" ]] || die "в $REL нет release.env"
  ENV_NAME="$(release_env "$REL")"
  [[ "$ENV_NAME" == staging || "$ENV_NAME" == prod ]] || die "неизвестное окружение «$ENV_NAME»"
  [[ "$(env_get DEPLOY_ENV "$REL/deploy/$ENV_NAME.env")" == "$ENV_NAME" ]] ||
    die "DEPLOY_ENV в deploy/$ENV_NAME.env не совпадает с release.env"
  check_network
  decrypt_secrets
  check_admin_allowlist
  compose config --quiet || die "compose config не прошёл"
  [[ "$PULL" == 0 ]] || registry_login
}

# Учётка registry только на чтение — в секретах окружения. Если её нет, считаем,
# что docker login на сервере уже выполнен.
registry_login() {
  local registry user password
  registry="$(env_get REGISTRY "$REL/deploy/$ENV_NAME.env")"
  user="$(env_get REGISTRY_USERNAME "$SECRETS")"
  password="$(env_get REGISTRY_PASSWORD "$SECRETS")"
  if [[ -n "$user" && -n "$password" ]]; then
    printf '%s' "$password" |
      docker login --username "$user" --password-stdin "${registry%%/*}" >/dev/null ||
      die "docker login в ${registry%%/*} не удался"
  fi
}

# После `up --wait` сервисы должны оставаться здоровыми ещё SETTLE_S секунд. Так ловится
# процесс, который успел стать healthy и сразу упал (например, bot с отозванным токеном: 401 на
# первом getUpdates): restart: unless-stopped поднял бы его снова, и деплой выглядел бы
# успешным. Недоступность ретрансляторов Bot API (§13.2) бот не роняет: runner повторяет
# getUpdates, пульс HEALTH_FILE идёт, деплой проходит. Её видно по событиям пула корней в логе
# бота (алерт §13.4 — с метриками бота), а откат релиза блокировку не лечит. Счётчик
# перезапусков сравнивается с моментом после выкатки: у контейнеров, которые compose не
# пересоздавал, он может быть ненулевым с прошлых дней.
settle_check() {
  local i id count state
  local -a names=("$@") ids=() counts=()
  for i in "${!names[@]}"; do
    id="$(compose ps -q "${names[$i]}")" || return 1
    [[ -n "$id" ]] || {
      log "${names[$i]}: контейнер не найден"
      return 1
    }
    count="$(docker inspect -f '{{.RestartCount}}' "$id")" || return 1
    ids+=("$id")
    counts+=("$count")
  done
  sleep "$SETTLE_S"
  for i in "${!names[@]}"; do
    state="$(docker inspect -f \
      '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}} {{.RestartCount}}' \
      "${ids[$i]}")" || return 1
    case "$state" in
    "running healthy ${counts[$i]}" | "running none ${counts[$i]}") ;;
    *)
      log "${names[$i]} нездоров после выкатки: $state (перезапусков до проверки: ${counts[$i]})"
      return 1
      ;;
    esac
  done
}

# Выкатывает релиз из REL. Каждый шаг проверяется явно: внутри функции, вызванной
# в условии, set -e не действует. Код ROLL_OUT_NOT_STARTED — остановились до первого изменения
# работающих сервисов (проверка архива WAL-G), откатывать нечего.
roll_out() {
  local skip_migrations="$1" i
  log "релиз $(env_get TAG "$REL/release.env") → tema-$ENV_NAME"

  if [[ "$PULL" != 0 ]]; then
    compose pull --quiet || return 1
  fi

  # postgres и valkey не пересоздаются при обычном деплое (см. команду infra).
  compose up -d --no-recreate --wait --wait-timeout "$WAIT_TIMEOUT" "${STATEFUL[@]}" || return 1

  if [[ "$skip_migrations" != yes ]]; then
    # До миграций: без работающего архива не будет точки PITR перед изменением схемы.
    walg_check || return "$ROLL_OUT_NOT_STARTED"
    log 'миграции'
    compose run --rm --no-deps migrate || return 1
  fi

  # API по одному (§13.3): пока один перезапускается, Caddy отправляет запросы во второй.
  # Перед следующей репликой ждём API_SETTLE_S — дольше health_interval в Caddyfile.prod:
  # активная проверка Caddy должна увидеть вернувшуюся реплику до остановки следующей,
  # иначе запросы ждут её до lb_try_duration.
  for i in "${!API_REPLICAS[@]}"; do
    if ((i > 0)); then sleep "$API_SETTLE_S"; fi
    log "перезапуск ${API_REPLICAS[$i]}"
    compose up -d --no-deps --wait --wait-timeout "$WAIT_TIMEOUT" "${API_REPLICAS[$i]}" || return 1
  done

  # --wait ждёт healthy: у bot и worker это свежий HEALTH_FILE (infra/docker/Dockerfile).
  log "перезапуск ${OTHER_SERVICES[*]}"
  compose up -d --no-deps --wait --wait-timeout "$WAIT_TIMEOUT" "${OTHER_SERVICES[@]}" || return 1

  log "проверка стабильности (${SETTLE_S} с)"
  settle_check "${API_REPLICAS[@]}" "${OTHER_SERVICES[@]}" || return 1
}

link_release() {
  ln -sfn "$2" "$BASE/$1"
}

current_release() {
  [[ -L "$BASE/current" ]] && readlink -f "$BASE/current" || true
}

# Релизы, из которых запущен мониторинг: его compose монтирует конфиги из каталога релиза,
# поэтому такой релиз не удаляем. Пусто, если мониторинг не запускали через deploy.sh.
# Берём все проекты tema-monitoring*, а не только monitoring_project: так защищён и релиз, из
# которого мониторинг запущен под прежним именем. Каталоги вне BASE/releases ни с чем не совпадут.
monitoring_releases() {
  docker ps -a --filter label=com.docker.compose.project \
    --format '{{.Label "com.docker.compose.project"}} {{.Label "com.docker.compose.project.working_dir"}}' |
    awk '$1 ~ /^tema-monitoring/ { print $2 }' |
    sed -n 's#/monitoring/*$##p' | sort -u
}

prune_releases() {
  local dir keep count=0
  local -a keep_dirs=()
  keep_dirs+=("$(current_release)")
  keep_dirs+=("$([[ -L "$BASE/previous" ]] && readlink -f "$BASE/previous" || true)")
  while IFS= read -r dir; do
    [[ -n "$dir" ]] && keep_dirs+=("$dir")
  done < <(monitoring_releases || true)
  # Самые новые первыми (имена каталогов — SHA, без пробелов); current, previous и релиз
  # мониторинга не трогаем никогда.
  while IFS= read -r dir; do
    dir="$(cd "$dir" && pwd -P)"
    for keep in "${keep_dirs[@]}"; do
      if [[ "$dir" == "$keep" ]]; then continue 2; fi
    done
    count=$((count + 1))
    if ((count > KEEP_RELEASES)); then rm -rf -- "$dir"; fi
  done < <(ls -1dt "$BASE"/releases/*/)
  # Образы старше недели, которые не использует ни один контейнер. Откат при
  # необходимости скачает их из registry заново.
  docker image prune -af --filter 'until=168h' >/dev/null || true
}

smoke_check() {
  local domain
  domain="$(env_get APP_DOMAIN "$REL/deploy/$ENV_NAME.env")"
  if curl -fsS --max-time 10 -o /dev/null "https://app.$domain/api/health"; then
    log "https://app.$domain/api/health — ok"
  else
    # Не фатально: при первом деплое сертификат может ещё выпускаться.
    log "ВНИМАНИЕ: https://app.$domain/api/health не ответил снаружи"
  fi
}

cmd_deploy() {
  local previous
  walg_check_validate
  lock_env

  previous="$(current_release)"
  use_release "$SCRIPT_REL"
  [[ "$(basename "$(dirname "$REL")")" == releases ]] || die "релиз должен лежать в $BASE/releases/"

  local rc=0
  roll_out no || rc=$?
  if ((rc == 0)); then
    if [[ -n "$previous" && "$previous" != "$REL" ]]; then
      link_release previous "$previous"
    fi
    link_release current "$REL"
    log 'готово'
    smoke_check
    prune_releases
    return 0
  fi
  if ((rc == ROLL_OUT_NOT_STARTED)); then
    die "деплой остановлен до миграций: работающий релиз не тронут. Выкатить без работающего" \
      "архива (осознанно) — WALG_CHECK=warn $0 deploy"
  fi

  log 'сбой выкатки'
  if [[ -n "$previous" && "$previous" != "$REL" ]]; then
    log "откат на $(basename "$previous")"
    use_release "$previous"
    roll_out yes || die 'откат тоже не удался — нужна ручная проверка'
    die "релиз $(basename "$SCRIPT_REL") откачен на $(basename "$previous")"
  fi
  die 'предыдущего релиза нет, откатывать некуда'
}

cmd_rollback() {
  local current target
  lock_env
  [[ -L "$BASE/previous" ]] || die 'предыдущего релиза нет'
  current="$(current_release)"
  target="$(readlink -f "$BASE/previous")"
  use_release "$target"
  roll_out yes || die 'откат не удался'
  link_release current "$target"
  [[ -n "$current" ]] && link_release previous "$current"
  log "откат на $(basename "$target") выполнен"
  smoke_check
}

cmd_infra() {
  walg_check_validate
  lock_env
  use_release "$(current_release)"
  log "ВНИМАНИЕ: пересоздание ${STATEFUL[*]} — короткий простой БД"
  [[ "$PULL" == 0 ]] || compose pull --quiet "${STATEFUL[@]}"
  compose up -d --wait --wait-timeout "$WAIT_TIMEOUT" "${STATEFUL[@]}"
  walg_check || die "${STATEFUL[*]} пересозданы, но архив WAL-G не пишется: PITR недоступен до исправления"
  log 'готово'
}

usage() {
  # Шапка файла: комментарии со второй строки до первой строки кода.
  awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "${BASH_SOURCE[0]}"
}

main() {
  local cmd="${1:-}"
  [[ $# -gt 0 ]] && shift
  case "$cmd" in
  deploy) cmd_deploy ;;
  rollback) cmd_rollback ;;
  infra) cmd_infra ;;
  status)
    use_release "$(current_release)"
    compose ps
    ;;
  compose)
    use_release "$(current_release)"
    compose "$@"
    ;;
  monitoring)
    use_release "$(current_release)"
    monitoring_compose "$@"
    ;;
  *)
    usage
    exit 2
    ;;
  esac
}

main "$@"
