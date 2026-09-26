#!/usr/bin/env bash
# Локальная проверка ретранслятора (этап 0.4; PLAN §13.2, §18 п.1). Нужны Docker и jq.
# Поднимает Caddy по compose.yaml с test/compose.test.yaml, заглушку апстрима и клиентов
# с фиксированными IP. Проверяет доступ, пересылку заголовков и отсутствие токена
# в выводе и на дисках Caddy. Всё создаёт под уникальным именем и удаляет за собой.
#
# Использование: infra/relay/test/run.sh [--no-telegram]
#   --no-telegram  не делать getMe через настоящий api.telegram.org
# Переменные:
#   RELAY_TEST_NET          — первые три октета тестовой подсети (по умолчанию 10.251.77);
#   RELAY_TEST_PORT         — порт на 127.0.0.1 для check.sh (по умолчанию 28443);
#   RELAY_TEST_HTTPS_PROXY  — прокси для Caddy → api.telegram.org, если машина в РФ и
#                             Telegram напрямую недоступен (как и задумано в PLAN §4).
set -euo pipefail

with_telegram=1
[[ ${1:-} == --no-telegram ]] && with_telegram=0

here=$(cd "$(dirname "$0")" && pwd)
relay_dir=$(dirname "$here")
project="tema-relay-test-$(date +%s)-$$"
node_image=node:24-alpine

export RELAY_TEST_NET=${RELAY_TEST_NET:-10.251.77}
export RELAY_TEST_PORT=${RELAY_TEST_PORT:-28443}
export RELAY_DOMAIN=tg-relay.localhost
# .30 — разрешённый клиент, .1 — шлюз сети: так приходят запросы с хоста через порт.
export RELAY_ALLOW_IPS="$RELAY_TEST_NET.30 $RELAY_TEST_NET.1"
export RELAY_UPSTREAM="http://$RELAY_TEST_NET.20:8081"
RELAY_KEY=$(openssl rand -hex 32)
export RELAY_KEY
relay_ip="$RELAY_TEST_NET.10"
allowed_ip="$RELAY_TEST_NET.30"
denied_ip="$RELAY_TEST_NET.31"
# Фейковый токен в формате настоящего: <id>:<35 символов>.
token="1234567890:TEST$(openssl rand -hex 16 | cut -c1-31)"
token_secret=${token#*:}

compose() {
  docker compose -p "$project" --project-directory "$relay_dir" \
    -f "$relay_dir/compose.yaml" -f "$here/compose.test.yaml" "$@"
}

cleanup() {
  compose down --remove-orphans --timeout 2 >/dev/null 2>&1 || true
  docker volume rm "${project}_caddy_data" >/dev/null 2>&1 || true
}
trap cleanup EXIT

# client <ip> <json-specs> — запросы к ретранслятору из контейнера с заданным IP.
client() {
  docker run --rm --network "${project}_relaytest" --ip "$1" \
    -e RELAY_IP="$relay_ip" -e RELAY_DOMAIN \
    -v "$here/client.mjs:/client.mjs:ro" "$node_image" node /client.mjs "$2"
}

failures=0
check() { # <название> <факт> <ожидание>
  if [[ $2 == "$3" ]]; then
    printf '  ok    %s\n' "$1"
  else
    printf '  FAIL  %s: получили «%s», ждали «%s»\n' "$1" "$2" "$3"
    failures=$((failures + 1))
  fi
}

# check_no_secrets <этап> — токен и ключ не должны появиться ни в выводе Caddy,
# ни в его записываемых каталогах (/data — том, /config и /tmp — tmpfs).
check_no_secrets() {
  local logs
  logs=$(compose logs --no-color --no-log-prefix caddy 2>&1)
  echo "  вывод Caddy ($1), строк: $(printf '%s\n' "$logs" | grep -c . || true)"
  printf '%s\n' "$logs" | sed 's/^/    | /'
  for needle in "$token_secret" "$RELAY_KEY" "/bot"; do
    if printf '%s' "$logs" | grep -qF -- "$needle"; then
      check "в выводе нет «${needle:0:8}…»" found absent
    else
      check "в выводе нет «${needle:0:8}…»" absent absent
    fi
  done
  if compose exec -T caddy grep -rlF -e "$token_secret" -e "$RELAY_KEY" /data /config /tmp \
    >/dev/null 2>&1; then
    check 'токена и ключа нет в /data, /config, /tmp' found absent
  else
    check 'токена и ключа нет в /data, /config, /tmp' absent absent
  fi
}

wait_ready() {
  for _ in $(seq 1 30); do
    if [[ $(client "$allowed_ip" '[{"path":"/healthz"}]' | jq -r '.[0].status') == 204 ]]; then
      return 0
    fi
    sleep 1
  done
  echo 'Caddy не ответил на /healthz за 30 с' >&2
  compose logs caddy >&2 || true
  exit 1
}

echo "== Проект $project: подъём Caddy и заглушки"
compose up -d --quiet-pull
wait_ready

echo '== Разрешённый клиент (IP из allowlist)'
specs=$(jq -nc --arg t "$token" --arg k "$RELAY_KEY" '[
  {path: "/bot\($t)/getMe", key: $k},
  {path: "/file/bot\($t)/photos/file_1.jpg", key: $k},
  {path: "/bot\($t)/getMe"},
  {path: "/bot\($t)/getMe", key: "wrong"},
  {path: "/other", key: $k},
  {path: "/healthz"},
  {path: "/bot\($t)/getMe", key: $k, hostHeader: "other.example"}
]')
r=$(client "$allowed_ip" "$specs")
upstream=$(jq -c '.[0].body | fromjson | .result' <<<"$r")
check 'getMe с ключом → 200' "$(jq -r '.[0].status' <<<"$r")" 200
check 'путь до апстрима без изменений' "$(jq -r .url <<<"$upstream")" "/bot$token/getMe"
check 'Host до апстрима = хост апстрима' "$(jq -r .headers.host <<<"$upstream")" "$RELAY_TEST_NET.20"
for h in x-relay-key x-forwarded-for x-forwarded-proto x-forwarded-host; do
  check "$h до апстрима не доходит" "$(jq -r --arg h "$h" '.headers[$h] // "нет"' <<<"$upstream")" нет
done
check '/file/bot… с ключом → 200' "$(jq -r '.[1].status' <<<"$r")" 200
check '/file/bot… путь сохранён' \
  "$(jq -r '.[1].body | fromjson | .result.url' <<<"$r")" "/file/bot$token/photos/file_1.jpg"
check 'без ключа → 403' "$(jq -r '.[2].status' <<<"$r")" 403
check 'неверный ключ → 403' "$(jq -r '.[3].status' <<<"$r")" 403
check '403 без тела' "$(jq -r '.[3].body' <<<"$r")" ''
check '403 без заголовка Server' "$(jq -r '.[3].headers.server // "нет"' <<<"$r")" нет
check 'чужой путь с ключом → 404' "$(jq -r '.[4].status' <<<"$r")" 404
check '/healthz → 204' "$(jq -r '.[5].status' <<<"$r")" 204
check 'Host ≠ SNI → 421' "$(jq -r '.[6].status' <<<"$r")" 421

echo '== Клиент не из allowlist'
specs=$(jq -nc --arg t "$token" --arg k "$RELAY_KEY" \
  '[{path: "/bot\($t)/getMe", key: $k}, {path: "/healthz"}]')
r=$(client "$denied_ip" "$specs")
check 'getMe с верным ключом → 403' "$(jq -r '.[0].status' <<<"$r")" 403
check '/healthz → 204' "$(jq -r '.[1].status' <<<"$r")" 204

echo '== check.sh с хоста: рабочий корень и мёртвый корень'
ca="$(mktemp)"
compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt >"$ca"
set +e
out=$(BOT_TOKEN="$token" TG_RELAY_SECRET="$RELAY_KEY" CHECK_CA_FILE="$ca" CHECK_TIMEOUT=5 \
  TG_API_ROOTS="https://$RELAY_DOMAIN:$RELAY_TEST_PORT/, https://$RELAY_DOMAIN:1" \
  "$relay_dir/check.sh" 2>&1)
code=$?
set -e
rm -f "$ca"
printf '%s\n' "$out" | sed 's/^/    | /'
check 'check.sh: код выхода 1 (один корень мёртв)' "$code" 1
check 'check.sh: итог' "$(printf '%s\n' "$out" | tail -n 1)" 'Итог: работают 1 из 2.'
check 'check.sh: без ключа → 403' "$(printf '%s\n' "$out" | grep -c 'ok    без ключа → 403')" 1
if printf '%s' "$out" | grep -qF -e "$token_secret" -e "$RELAY_KEY"; then
  check 'check.sh не печатает токен и ключ' found absent
else
  check 'check.sh не печатает токен и ключ' absent absent
fi

echo '== Битые и оборванные запросы с токеном (ответы — для сведения, главное — логи ниже)'
specs=$(jq -nc --arg t "$token" --arg k "$RELAY_KEY" --arg d "$RELAY_DOMAIN" '[
  {raw: "GET /bot\($t)/getMe HTTP/1.1\r\nHost: \($d)\r\n\r\n", tls: false},
  {raw: "GET /bot\($t)/getMe HTTP/7.0\r\nHost: \($d)\r\n\r\n"},
  {raw: "GET /bot\($t)/getMe HTTP/1.1\r\nHost: \($d)\r\nBad Header \($t)\r\n\r\n"},
  {raw: "GET /bot\($t)/%zz HTTP/1.1\r\nHost: \($d)\r\nX-Relay-Key: \($k)\r\n\r\n"},
  {raw: "GET /bot\($t)/getMe HTTP/1.1\r\nHost: \($d)\r\nX-Pad: {PAD}\r\n\r\n", pad: 1100000},
  {raw: "POST /bot\($t)/sendMessage HTTP/1.1\r\nHost: \($d)\r\nX-Relay-Key: \($k)\r\nContent-Type: application/json\r\nContent-Length: 1000\r\n\r\n{\"chat_id\":1", end: false},
  {raw: "PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n/bot\($t)/getMe garbage", alpn: ["h2"]},
  {raw: "GET /bot\($t)/getMe HTTP/1.1\r\nHost: \($d)\r\n\r\n", servername: "unknown.example"}
]')
r=$(client "$allowed_ip" "$specs")
jq -r '.[] | "  ·     \(.firstLine | if . == "" then "(соединение закрыто без ответа)" else . end)"' <<<"$r"
check 'HTTP на TLS-порт → 400' "$(jq -r '.[0].firstLine' <<<"$r")" 'HTTP/1.0 400 Bad Request'

echo '== Ошибка апстрима (заглушка остановлена)'
compose stop --timeout 1 stub >/dev/null 2>&1
r=$(client "$allowed_ip" "$(jq -nc --arg t "$token" --arg k "$RELAY_KEY" \
  '[{path: "/bot\($t)/sendMessage?chat_id=1&text=hi", key: $k}]')")
check 'апстрим недоступен → 502' "$(jq -r '.[0].status' <<<"$r")" 502
check_no_secrets 'заглушка'

if [[ $with_telegram == 1 ]]; then
  echo '== Настоящий api.telegram.org, фейковый токен'
  RELAY_UPSTREAM=https://api.telegram.org RELAY_TEST_CADDY_PROXY=${RELAY_TEST_HTTPS_PROXY:-} \
    compose up -d --no-deps caddy >/dev/null 2>&1
  wait_ready
  r=$(client "$allowed_ip" "$(jq -nc --arg t "$token" --arg k "$RELAY_KEY" \
    '[{path: "/bot\($t)/getMe", key: $k}]')")
  status=$(jq -r '.[0].status' <<<"$r")
  if [[ $status == 502 ]]; then
    echo '  SKIP  api.telegram.org недоступен из Docker (502); задайте RELAY_TEST_HTTPS_PROXY'
  else
    check 'getMe у Telegram → 401' "$status" 401
    check 'ответ от Telegram' "$(jq -r '.[0].body | fromjson | .description' <<<"$r")" Unauthorized
  fi
  check_no_secrets 'Telegram'
fi

echo
if ((failures > 0)); then
  echo "ИТОГ: провалено проверок — $failures"
  exit 1
fi
echo 'ИТОГ: все проверки пройдены'
