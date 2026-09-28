#!/usr/bin/env bash
# Смоук dev-инфры картинок и маршрутов Caddy (этап 0.2): caddy → imgcache → imgproxy, MISS→HIT,
# отказы (подпись, не-пресеты, POST), маршруты /api, /pay, / (502 — нормально, если API/Vite не запущены).
# Запуск из корня: bash infra/dev/smoke.sh   (сервисы подняты: pnpm infra:up)
set -euo pipefail

cd "$(dirname "$0")/../.."
compose=(docker compose -f infra/compose.yaml)
base=https://app.localhost:8443
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
fail=0

[[ -f infra/dev/images/test/product.png ]] || node infra/dev/make-test-images.ts >/dev/null
"${compose[@]}" cp caddy:/data/caddy/pki/authorities/local/root.crt "$tmp/root.crt" >/dev/null 2>&1

# Проверка TLS идёт по корню локального CA Caddy, app.localhost → 127.0.0.1.
req() {
  curl -sS --cacert "$tmp/root.crt" --resolve app.localhost:8443:127.0.0.1 -o "$tmp/body" \
    -w '%{http_code} %header{x-cache-status} %header{content-type}' "$@"
}
sign() { node --env-file=infra/imgproxy/dev.env infra/dev/sign-img-url.ts "$@" | head -1; }
check() { # имя, ожидаемый префикс ответа, фактический ответ
  if [[ "$3" == "$2"* ]]; then echo "ok    $1: $3"; else echo "FAIL  $1: ждали «$2…», получили «$3»"; fail=1; fi
}

# Свежий ключ кэша на каждый прогон: пресет, которого ещё не было, даёт MISS, повтор — HIT.
run=$(date +%s)
cp infra/dev/images/test/product.png "infra/dev/images/test/smoke-$run.png"
trap 'rm -rf "$tmp" "infra/dev/images/test/smoke-$run.png"' EXIT

p=$(sign card:x3 "test/smoke-$run.png" avif)
check 'avif, первый запрос' '200 MISS image/avif' "$(req "$base$p")"
check 'avif, повтор' '200 HIT image/avif' "$(req "$base$p")"
check 'query не создаёт новый ключ' '200 HIT' "$(req "$base$p?bust=$run")"
check 'HEAD' '200 HIT' "$(req -I "$base$p")"
check 'POST запрещён' '403' "$(req -X POST "$base$p")"

p=$(sign supplier-hero:x2 "test/smoke-$run.png" webp --plain)
check 'plain URL (local:///)' '200 MISS image/webp' "$(req "$base$p")"
check 'plain URL, повтор' '200 HIT image/webp' "$(req "$base$p")"

# Фото профиля (пресет avatar, §5.4) — своя зона кэша: копии, которые не спрашивали 7 дней,
# nginx удаляет (infra/nginx-imgcache). Файл кэша начинается с заголовка «KEY: <путь>».
in_zone() { # зона, путь → сколько файлов кэша с этим ключом
  "${compose[@]}" exec -T imgcache sh -c "grep -rlF 'KEY: $2' /var/cache/nginx/$1 | wc -l | tr -d ' '"
}
p=$(sign avatar:x3 "test/smoke-$run.png" avif)
check 'фото профиля, первый запрос' '200 MISS image/avif' "$(req "$base$p")"
check 'фото профиля, повтор' '200 HIT image/avif' "$(req "$base$p")"
check 'фото профиля — в зоне avatar' '1' "$(in_zone avatar "$p")"
check 'фото профиля — не в общей зоне' '0' "$(in_zone img "$p")"

bad=$(sed -E 's#^/img/[^/]+/#/img/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/#' <<<"$p")
check 'неверная подпись' '403' "$(req "$base$bad")"
check 'без подписи (insecure)' '403' "$(req "$base/img/insecure/card/plain/local:///test/product.png@webp")"
check 'подписанные опции вместо пресета' '404' "$(req "$base$(sign rs:fill:10:10 test/product.png webp)")"
check 'нет оригинала' '404' "$(req "$base$(sign card "test/missing-$run.png" webp)")"
check 'выход из папки источника' '404' "$(req "$base$(sign card ../imgproxy/presets.conf webp)")"
check 'imgcache напрямую (:8081)' '200' \
  "$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:8081$(sign card:x3 "test/smoke-$run.png" avif)")"

# Маршруты Caddy: 2xx/4xx — ответил апстрим на хосте; 502 — апстрим не запущен.
for path in /api/health /pay/x /; do
  code=$(req "$base$path" | cut -d' ' -f1)
  echo "info  $path → $code"
done
check 'http → https' '308' "$(curl -sS -o /dev/null -w '%{http_code}' --resolve app.localhost:8080:127.0.0.1 http://app.localhost:8080/)"

exit "$fail"
