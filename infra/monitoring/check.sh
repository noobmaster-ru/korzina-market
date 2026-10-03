#!/usr/bin/env bash
# Проверка конфигов мониторинга теми же образами, что в compose.yaml (версии берутся оттуда):
#   compose config · promtool check config/rules + unit-тест правил · amtool check-config
#   (конфиг Alertmanager, собранный compose из env) · loki -verify-config ·
#   alloy validate/fmt + прогон маскирования логов на testdata (§13.4: initData, email, токены) ·
#   шлюз алертов tg-alert-gw: проверка адреса ретранслятора и живая доставка Alertmanager →
#   шлюз → заглушка ретранслятора; токена и X-Relay-Key нет в логах (§13.2, §13.4).
#
#   infra/monitoring/check.sh        # нужны Docker и python3
# Живые проверки поднимают свои контейнеры tema-monitoring-check-<pid>* (compose-проект шлюза,
# PostgreSQL для выборки postgres-exporter) и удаляют их в конце. Запущенный мониторинг и
# dev-окружение они не трогают.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
compose=(docker compose -f "${here}/compose.yaml" --profile agent --profile server)
tmp=$(mktemp -d)
gw_compose=()
pgx="tema-monitoring-check-$$-pgx"
cleanup() {
	if [[ ${#gw_compose[@]} -gt 0 ]]; then
		"${gw_compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
	fi
	docker rm -f "${pgx}-pg" "${pgx}-exporter" >/dev/null 2>&1 || true
	docker network rm "$pgx" >/dev/null 2>&1 || true
	rm -rf "$tmp"
}
trap cleanup EXIT

step() { printf '\n==> %s\n' "$*"; }
fail() {
	printf 'FAIL: %s\n' "$*" >&2
	exit 1
}
image_of() { "${compose[@]}" config --images | grep -m1 "^$1:" || fail "в compose.yaml нет образа $1"; }

step "docker compose config"
"${compose[@]}" config -q
APP_NETWORK_EXTERNAL=false "${compose[@]}" config -q

prometheus=$(image_of prom/prometheus)
alertmanager=$(image_of prom/alertmanager)
loki=$(image_of grafana/loki)
alloy=$(image_of grafana/alloy)
caddy=$(image_of caddy)
pg_exporter=$(image_of prometheuscommunity/postgres-exporter)
postgres=postgres:18-alpine # Изолированная проверка legacy-выборки, не сервис приложения.

step "promtool (${prometheus})"
docker run --rm -v "${here}/prometheus:/etc/prometheus:ro" -w /etc/prometheus --entrypoint promtool "$prometheus" \
	test rules tests/tema.test.yml legacy/wal.test.yml
# Цели из env: compose собирает файлы targets/*.yml — собираем их так же и проверяем конфиг вместе
# с ними: синтаксис, правила и то, что каждая цель разбирается через file_sd.
"${compose[@]}" config --format json >"${tmp}/compose.json"
python3 - "${tmp}/compose.json" "$tmp" <<'EOF'
import json, pathlib, sys
cfg = json.load(open(sys.argv[1]))["configs"]
out = pathlib.Path(sys.argv[2])
(out / "targets").mkdir()
for name, c in cfg.items():
    if name.startswith("targets_"):
        (out / "targets" / f"{name[len('targets_'):]}.yml").write_text(c["content"])
EOF
sed 's|/etc/prometheus/targets/|/t/targets/|' "${here}/prometheus/prometheus.yml" >"${tmp}/prometheus.yml"
docker run --rm -v "${tmp}:/t:ro" -v "${here}/prometheus/rules:/etc/prometheus/rules:ro" -w /t --entrypoint sh "$prometheus" -c \
	'promtool check config /t/prometheus.yml &&
	 for f in /t/targets/*.yml; do promtool check service-discovery /t/prometheus.yml "$(basename "$f" .yml)" >/dev/null || exit 1; done' ||
	fail "цели Prometheus из env не разбираются"

step "postgres-exporter: выборка очереди архивации WAL (postgres-exporter/queries.yaml, ${pg_exporter})"
# По pg_archive_ready_* работает алерт WalArchiveFailing, а флаг --extend.query-path помечен в
# экспортере DEPRECATED: при обновлении образа это ловится здесь. Роль — как в проде, только
# pg_monitor (README.md, «Роль для postgres-exporter»).
docker network create "$pgx" >/dev/null
docker run -d --name "${pgx}-pg" --network "$pgx" --network-alias postgres \
	-e POSTGRES_USER=tema -e POSTGRES_PASSWORD=check -e POSTGRES_DB=tema "$postgres" >/dev/null
for _ in $(seq 1 60); do
	docker exec "${pgx}-pg" pg_isready -q -U tema -d tema 2>/dev/null && break
	sleep 1
done
docker exec "${pgx}-pg" psql -q -U tema -d tema -v ON_ERROR_STOP=1 \
	-c "CREATE ROLE monitoring LOGIN PASSWORD 'check'" -c 'GRANT pg_monitor TO monitoring' ||
	fail "PostgreSQL для проверки экспортера не поднялся"
docker run -d --name "${pgx}-exporter" --network "$pgx" \
	-e DATA_SOURCE_URI='postgres:5432/tema?sslmode=disable' -e DATA_SOURCE_USER=monitoring -e DATA_SOURCE_PASS=check \
	-v "${here}/postgres-exporter/queries.yaml:/etc/postgres-exporter/queries.yaml:ro" \
	"$pg_exporter" --extend.query-path=/etc/postgres-exporter/queries.yaml >/dev/null
metrics=""
for _ in $(seq 1 20); do
	metrics=$(docker exec "${pgx}-exporter" wget -q -O - http://127.0.0.1:9187/metrics 2>/dev/null || true)
	[[ $metrics == *'pg_archive_ready_segments{'* ]] && break
	sleep 1
done
for m in pg_archive_ready_segments pg_archive_ready_oldest_age_seconds; do
	grep -q "^${m}{" <<<"$metrics" || {
		docker logs --tail 20 "${pgx}-exporter" >&2
		fail "postgres-exporter не отдаёт ${m}: алерт WalArchiveFailing ослепнет"
	}
done
grep -q '^pg_exporter_user_queries_load_error{.*} 0$' <<<"$metrics" || fail "postgres-exporter не загрузил queries.yaml"
docker rm -f "${pgx}-pg" "${pgx}-exporter" >/dev/null
docker network rm "$pgx" >/dev/null
echo "OK: pg_archive_ready_* отдаются под ролью с pg_monitor"

step "amtool check-config (${alertmanager})"
ALERT_TG_CHAT_ID=-1001234567890 "${compose[@]}" config --format json |
	python3 -c 'import json,sys; print(json.load(sys.stdin)["configs"]["alertmanager_config"]["content"])' \
		>"${tmp}/alertmanager.yml"
docker run --rm -v "${tmp}:/c:ro" --entrypoint amtool "$alertmanager" check-config /c/alertmanager.yml
# Секретов у Alertmanager быть не должно: токен и X-Relay-Key есть только у tg-alert-gw (§13.4).
if sed 's/#.*//' "${tmp}/alertmanager.yml" | grep -Eq 'bot_token_file|X-Relay-Key|/run/secrets'; then
	fail "в конфиге Alertmanager есть секреты, а они должны быть только у tg-alert-gw"
fi

step "loki -verify-config (${loki})"
docker run --rm -v "${here}/loki:/etc/loki:ro" "$loki" -config.file=/etc/loki/config.yaml -verify-config
echo "OK"

step "alloy validate + fmt (${alloy})"
docker run --rm -v "${here}/alloy:/c:ro" -e LOKI_PUSH_URL=http://loki:3100/loki/api/v1/push -e ALLOY_HOST_LABEL=check \
	"$alloy" validate /c/config.alloy
docker run --rm -v "${here}/alloy:/c:ro" "$alloy" fmt /c/config.alloy | diff -q - "${here}/alloy/config.alloy" >/dev/null ||
	fail "alloy/config.alloy не отформатирован: alloy fmt -w"

step "маскирование логов: testdata/redact-input.log → loki.process \"redact\" → loki.echo"
# Берём блок loki.process "redact" из боевого конфига как есть и подключаем к файлу и echo.
awk '/^loki.process "redact" \{/ { on = 1 } on { print } on && /^\}/ { exit }' "${here}/alloy/config.alloy" |
	sed 's|loki.write.default.receiver|loki.echo.out.receiver|' >"${tmp}/redact.alloy"
cat >>"${tmp}/redact.alloy" <<'EOF'

loki.source.file "input" {
	targets    = [{"__path__" = "/in/redact-input.log"}]
	forward_to = [loki.process.redact.receiver]
}

loki.echo "out" { }
EOF
docker run --rm -v "${here}/alloy/testdata:/in:ro" -v "${tmp}:/c:ro" --entrypoint sh "$alloy" -c \
	'timeout 8 alloy run --storage.path=/tmp/alloy --disable-reporting /c/redact.alloy 2>&1; true' >"${tmp}/echo.log"
entries=$(grep -c 'msg="received log entry".*component_id=loki.echo.out' "${tmp}/echo.log" || true)
lines=$(grep -c '' "${here}/alloy/testdata/redact-input.log")
[[ $entries -eq $lines ]] || { cat "${tmp}/echo.log"; fail "Alloy вернул ${entries} строк из ${lines}"; }
for secret in 279058397 Vladislav vlad_tg c501b71e775f74ce10e377dea85a7ea24ecd640b223ea86dfe453e0eaed2e2b2 \
	AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawx sess_q9Xk2mWbV7yR4tP1zL8nC3dF6hJ0gS5a live_hgE3b8sM2XJx0Z7xk \
	ivan.petrov example.co.uk relay-secret-0123456789abcdef hunter2 zL-ucjNyREiHDE8aihFwpfR9agg \
	Zx9-TestPass-123 JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXQ KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU 'ops%40' ops@; do
	if grep -q -- "$secret" "${tmp}/echo.log"; then
		grep -- "$secret" "${tmp}/echo.log" >&2
		fail "в логе осталось «${secret}»"
	fi
done
grep -q 'user=tema database=tema' "${tmp}/echo.log" || fail "маскирование задело обычную строку лога PostgreSQL"
echo "OK: ${entries} строк, секреты замаскированы"

step "шлюз алертов: caddy validate + fmt (tg-alert-gw/Caddyfile, ${caddy})"
docker run --rm -v "${here}/tg-alert-gw:/c:ro" -e ALERT_TG_API_URL=https://tg-relay.example.ru "$caddy" \
	caddy validate --config /c/Caddyfile --adapter caddyfile 2>&1 | tail -1
docker run --rm -v "${here}/tg-alert-gw:/c:ro" "$caddy" caddy fmt /c/Caddyfile | diff -q - "${here}/tg-alert-gw/Caddyfile" >/dev/null ||
	fail "tg-alert-gw/Caddyfile не отформатирован: caddy fmt --overwrite"

step "шлюз алертов: выбор режима по ALERT_TG_API_URL (tg-alert-gw/entrypoint.sh)"
# caddy подменён скриптом, который печатает подкоманду: run — проксирование, respond — ошибка.
docker run --rm --tmpfs /run/secrets -v "${here}/tg-alert-gw/entrypoint.sh:/e.sh:ro" --entrypoint sh "$caddy" -c '
	mkdir -p /tmp/bin && printf "#!/bin/sh\necho \"\$1\"\n" >/tmp/bin/caddy && chmod +x /tmp/bin/caddy
	export PATH="/tmp/bin:$PATH"
	printf x >/run/secrets/alert_tg_bot_token && printf y >/run/secrets/tg_relay_secret
	rc=0
	check() {
		got=$(ALERT_TG_API_URL="$1" sh /e.sh)
		[ "$got" = "$2" ] || { echo "ALERT_TG_API_URL=«$1»: ждали $2, получили $got" >&2; rc=1; }
	}
	check "" respond
	check https://api.telegram.org respond
	check HTTPS://API.Telegram.org/ respond
	check https://api.telegram.org:443 respond
	check http://api.telegram.org respond
	check https://tg-relay.example.ru/ respond
	check https://tg-relay.example.ru/bot respond
	check http://tg-relay.example.ru respond
	check http://10.0.0.5:8080 respond
	check ftp://tg-relay.example.ru respond
	check tg-relay.example.ru respond
	check https://tg-relay.example.ru run
	check https://tg-relay-kz.example.ru:8443 run
	check http://relay-stub:8080 run
	: >/run/secrets/tg_relay_secret
	check https://tg-relay.example.ru respond
	exit $rc' || fail "tg-alert-gw/entrypoint.sh пропускает неверный ALERT_TG_API_URL или пустой секрет"
echo "OK"

step "шлюз алертов: Alertmanager → tg-alert-gw → заглушка ретранслятора"
# Настоящие compose.yaml и конфиг Alertmanager. Отличия: заглушка вместо ретранслятора NL
# (как и он, отвечает 403 без верного X-Relay-Key) и group_wait 1s вместо 30s.
gw_token='7000000001:AAFcheckOnlyNotARealToken_0123456789'
gw_key='check-relay-key-0123456789abcdef'
gw_project="tema-monitoring-check-$$"
cat >"${tmp}/stub.caddy" <<'EOF'
{
	admin off
	auto_https off
}

:8080 {
	log {
		output stdout
		format json
	}
	@ok header X-Relay-Key {$STUB_KEY}
	handle @ok {
		header Content-Type application/json
		respond `{"ok":true,"result":{"message_id":1,"date":0,"chat":{"id":-1001234567890,"type":"supergroup"},"text":"ok"}}` 200
	}
	respond 403
}
EOF
sed 's/^\(  *group_wait:\).*/\1 1s/' "${tmp}/alertmanager.yml" >"${tmp}/alertmanager-check.yml"
cat >"${tmp}/compose.check.yaml" <<EOF
services:
  relay-stub:
    image: ${caddy}
    environment:
      STUB_KEY: ${gw_key}
    volumes: ['${tmp}/stub.caddy:/etc/caddy/Caddyfile:ro']
    networks: [monitoring]
  alertmanager:
    configs: !override
      - { source: alertmanager_check, target: /etc/alertmanager/alertmanager.yml }
    # Без публикации порта: не мешает запущенному рядом мониторингу.
    ports: !reset []
configs:
  alertmanager_check:
    file: ${tmp}/alertmanager-check.yml
EOF
# Через export, а не `env …` в массиве: так отдельный запуск может переопределить переменную
# префиксом (TG_RELAY_SECRET=… "${gw_compose[@]}" …).
export ALERT_TG_BOT_TOKEN="$gw_token" TG_RELAY_SECRET="$gw_key" ALERT_TG_API_URL=http://relay-stub:8080 \
	ALERT_TG_CHAT_ID=-1001234567890 APP_NETWORK="${gw_project}_app" APP_NETWORK_EXTERNAL=false
gw_compose=(docker compose -p "$gw_project" -f "${here}/compose.yaml" -f "${tmp}/compose.check.yaml" --profile server)
"${gw_compose[@]}" up -d --wait --wait-timeout 60 relay-stub tg-alert-gw alertmanager >"${tmp}/up.log" 2>&1 ||
	{ tail -5 "${tmp}/up.log"; "${gw_compose[@]}" ps -a; fail "не поднялись relay-stub, tg-alert-gw и alertmanager"; }

am_logs() { "${gw_compose[@]}" logs --no-color alertmanager 2>&1; }
stub_logs() { "${gw_compose[@]}" logs --no-color --no-log-prefix relay-stub 2>/dev/null; }
alert() {
	"${gw_compose[@]}" exec -T alertmanager \
		amtool --alertmanager.url=http://127.0.0.1:9093 alert add "alertname=$1" severity=critical
}
wait_for() { # $1 — что ждём, дальше — команда проверки
	local what=$1
	shift
	for _ in $(seq 1 30); do
		if "$@"; then return 0; fi
		sleep 1
	done
	am_logs | tail -20
	fail "не дождались: ${what}"
}
stub_got_send() { stub_logs | grep -q 'sendMessage.*"status":200'; }
am_log_has() { am_logs | grep -F -- "$1" | grep -qF -- "$2"; }
gw_unhealthy() {
	! "${gw_compose[@]}" exec -T tg-alert-gw wget -q -O /dev/null http://127.0.0.1:8080/healthz 2>/dev/null
}

alert TemaCheckDelivered
wait_for "sendMessage с верным ключом на заглушке" stub_got_send
stub_logs | grep sendMessage | python3 -c '
import json, sys
token, key = sys.argv[1], sys.argv[2]
for line in sys.stdin:
    entry = json.loads(line)
    if entry.get("status") != 200:
        continue
    request = entry["request"]
    assert request["uri"] == f"/bot{token}/sendMessage", "URI без настоящего токена"
    assert request["headers"].get("X-Relay-Key") == [key], "нет верного X-Relay-Key"
    assert "X-Forwarded-For" not in request["headers"], "X-Forwarded-For ушёл ретранслятору"
    assert request["host"] == "relay-stub", "Host не равен адресу ретранслятора"
    sys.exit(0)
sys.exit("нет запроса со статусом 200")' "$gw_token" "$gw_key" || fail "шлюз отправил не тот запрос"
if am_log_has TemaCheckDelivered 'Notify attempt failed'; then
	fail "Alertmanager считает доставку TemaCheckDelivered неудачной"
fi
echo "OK: токен и X-Relay-Key подставил шлюз, ответ Bot API дошёл до Alertmanager"

# Неверный ключ ретранслятора → 403 без тела → понятная ошибка в логе Alertmanager.
TG_RELAY_SECRET=wrong-key "${gw_compose[@]}" up -d --force-recreate --wait --wait-timeout 60 tg-alert-gw \
	>/dev/null 2>&1 || fail "tg-alert-gw не пересоздан"
alert TemaCheckRelayDenied
wait_for "ошибки 403 в логе Alertmanager" am_log_has TemaCheckRelayDenied 'ретранслятор ответил 403'
echo "OK: ответ 403 от ретранслятора виден в логе Alertmanager"

# Ретранслятор недоступен → 502 с причиной, без URI.
"${gw_compose[@]}" stop relay-stub >/dev/null 2>&1
alert TemaCheckRelayDown
wait_for "ошибки 502 в логе Alertmanager" am_log_has TemaCheckRelayDown 'нет ответа от ретранслятора'
echo "OK: недоступность ретранслятора видна в логе Alertmanager"

# api.telegram.org вместо ретранслятора → шлюз не проксирует, healthcheck падает, причина — в логе Alertmanager.
ALERT_TG_API_URL=https://api.telegram.org "${gw_compose[@]}" up -d --force-recreate tg-alert-gw >/dev/null 2>&1 ||
	fail "tg-alert-gw не пересоздан"
wait_for "режима ошибки шлюза" gw_unhealthy
alert TemaCheckMisconfigured
wait_for "ошибки конфигурации в логе Alertmanager" am_log_has TemaCheckMisconfigured 'указывает на api.telegram.org'
echo "OK: ошибка конфигурации шлюза видна в логе Alertmanager и в healthcheck"

gw_container=$("${gw_compose[@]}" ps -q tg-alert-gw)
[[ $(docker inspect -f '{{.HostConfig.LogConfig.Type}}' "$gw_container") == none ]] ||
	fail "у tg-alert-gw включены логи Docker"
for secret in "$gw_token" "${gw_token#*:}" "$gw_key"; do
	if am_logs | grep -qF -- "$secret"; then
		fail "секрет попал в лог Alertmanager"
	fi
done
echo "OK: токена и X-Relay-Key нет в логе Alertmanager, логи шлюза выключены"

printf '\nOK: конфиги мониторинга валидны.\n'
