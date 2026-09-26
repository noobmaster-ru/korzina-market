#!/bin/sh
# shellcheck shell=busybox
# Точка входа шлюза алертов (tg-alert-gw/Caddyfile, PLAN §13.2, §13.4).
#
# Проверяет адрес ретранслятора и секреты, затем запускает Caddy. Логов у контейнера нет
# (logging: none), поэтому ошибку конфигурации шлюз не печатает, а отвечает ею на каждый
# запрос в формате Bot API:
#   - Alertmanager пишет её в свой лог: «Notify attempt failed … telegram: tg-alert-gw: …»;
#   - /healthz тоже отвечает 502, и `docker compose ps` показывает контейнер unhealthy.
set -eu

fail() {
	exec caddy respond --listen :8080 --status 502 \
		--header 'Content-Type: application/json' \
		--body "{\"ok\":false,\"error_code\":502,\"description\":\"tg-alert-gw: $1\"}"
}

url="${ALERT_TG_API_URL:-}"
url_lc=$(printf '%s' "$url" | tr '[:upper:]' '[:lower:]')

case "$url_lc" in
"")
	fail "не задан ALERT_TG_API_URL: адрес ретранслятора https://tg-relay.<domain> (PLAN §13.2)"
	;;
https://api.telegram.org | https://api.telegram.org[:/]* | http://api.telegram.org*)
	# Напрямую из РФ api.telegram.org недоступен, а X-Relay-Key ушёл бы в Telegram (§13.2).
	fail "ALERT_TG_API_URL указывает на api.telegram.org, нужен адрес ретранслятора (PLAN §13.2)"
	;;
*://*/*)
	fail "ALERT_TG_API_URL: только схема и хост, без пути и / на конце"
	;;
https://?*) ;;
http://*.*)
	# Токен и X-Relay-Key не должны идти открытым текстом по сети.
	fail "ALERT_TG_API_URL: для внешнего адреса нужен https://"
	;;
http://?*)
	# Имя сервиса во внутренней сети docker без точек (например, заглушка в check.sh).
	;;
*)
	fail "ALERT_TG_API_URL должен начинаться с https://"
	;;
esac

for secret in alert_tg_bot_token tg_relay_secret; do
	[ -s "/run/secrets/${secret}" ] || fail "пустой секрет ${secret} (infra/monitoring/README.md, раздел «Секреты»)"
done

exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
