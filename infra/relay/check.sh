#!/usr/bin/env bash
# Проверка корней Bot API с VPS в РФ (этап 0.4; PLAN §13.2, §18 п.1).
# Для каждого корня из TG_API_ROOTS:
#   - getMe с X-Relay-Key → ждём 200 и "ok":true;
#   - у ретранслятора getMe без ключа → ждём 403, то есть секрет действительно проверяется.
# Токен и ключ не печатаются и не попадают в аргументы процессов (видны в ps):
# curl читает URL и заголовок из stdin. Прокси из окружения игнорируется: бот (Node fetch)
# его тоже не использует, иначе проверка показала бы не тот маршрут.
#
# Использование: check.sh [env-файл]
#   env-файл — строки KEY=VALUE (например, расшифрованный .env). Без него — текущее окружение,
#   например: sops exec-env <файл секретов> 'infra/relay/check.sh'
# Переменные: BOT_TOKEN, TG_API_ROOTS (через запятую), TG_RELAY_SECRET (нужен для
#   ретрансляторов), CHECK_TIMEOUT (с, по умолчанию 10), CHECK_CA_FILE (свой CA — только
#   для локального теста test/run.sh).
# Код выхода: 0 — все корни работают, 1 — хотя бы один нет, 2 — ошибка запуска.
set -uo pipefail

# Берём из файла только нужные ключи, не исполняя его.
if [[ $# -ge 1 ]]; then
  [[ -r $1 ]] || { echo "Не читается файл: $1" >&2; exit 2; }
  while IFS= read -r line || [[ -n $line ]]; do
    case $line in
      BOT_TOKEN=* | TG_API_ROOTS=* | TG_RELAY_SECRET=* | CHECK_TIMEOUT=* | CHECK_CA_FILE=*)
        name=${line%%=*}
        value=${line#*=}
        value=${value%\"}
        value=${value#\"}
        value=${value%\'}
        value=${value#\'}
        export "$name=$value"
        ;;
    esac
  done <"$1"
fi

if [[ -z ${BOT_TOKEN:-} || -z ${TG_API_ROOTS:-} ]]; then
  echo 'Нужны BOT_TOKEN и TG_API_ROOTS (в окружении или в env-файле).' >&2
  exit 2
fi
command -v curl >/dev/null || { echo 'Нужен curl.' >&2; exit 2; }

timeout=${CHECK_TIMEOUT:-10}
secret=${TG_RELAY_SECRET:-}
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
body="$tmp/body"
errors="$tmp/errors"

# Страховка: даже если секрет окажется в сообщении curl, в вывод он не попадёт.
redact() {
  local text=$1
  text=${text//"$BOT_TOKEN"/***}
  [[ -n $secret ]] && text=${text//"$secret"/***}
  printf '%s' "$text"
}

# probe <корень> <с ключом: 1|0> → «<HTTP-код> <время>»; тело — в $body, ошибки — в $errors.
probe() {
  {
    printf 'url = "%s/bot%s/getMe"\n' "$1" "$BOT_TOKEN"
    [[ $2 == 1 ]] && printf 'header = "X-Relay-Key: %s"\n' "$secret"
    [[ -n ${CHECK_CA_FILE:-} ]] && printf 'cacert = "%s"\n' "$CHECK_CA_FILE"
  } | curl --config - --silent --show-error --noproxy '*' --proto '=https' \
    --max-time "$timeout" --output "$body" --write-out '%{http_code} %{time_total}' \
    2>"$errors"
}

json_field() { # <поле> — строковое поле из тела ответа, без jq
  sed -n "s/.*\"$1\":\"\\([^\"]*\\)\".*/\\1/p" "$body" | head -n 1
}

total=0
working=0
IFS=',' read -r -a roots <<<"$TG_API_ROOTS"
for root in "${roots[@]}"; do
  root=$(printf '%s' "$root" | tr -d '[:space:]')
  root=${root%/}
  [[ -z $root ]] && continue
  total=$((total + 1))
  host=${root#*://}
  host=${host%%[:/]*}
  relay=1
  [[ $host == api.telegram.org ]] && relay=0

  if ((relay)); then
    echo "Корень $total: $root (ретранслятор)"
    if [[ -z $secret ]]; then
      echo '  FAIL  TG_RELAY_SECRET не задан'
      continue
    fi
  else
    echo "Корень $total: $root (напрямую, без ключа)"
  fi

  : >"$body"
  result=$(probe "$root" "$relay")
  code=${result%% *}
  seconds=${result#* }
  if [[ $code == 200 ]] && grep -q '"ok":true' "$body"; then
    username=$(json_field username)
    echo "  ok    getMe → 200 за ${seconds} с${username:+, @$username}"
    root_ok=1
  elif [[ $code == 000 ]]; then
    echo "  FAIL  getMe: нет ответа — $(redact "$(tr '\n' ' ' <"$errors")")"
    root_ok=0
  else
    description=$(json_field description)
    echo "  FAIL  getMe → $code${description:+ ($description)}"
    root_ok=0
  fi

  # Без ответа на getMe проверять ключ бессмысленно.
  if ((relay)) && [[ $code != 000 ]]; then
    : >"$body"
    result=$(probe "$root" 0)
    code=${result%% *}
    if [[ $code == 403 ]]; then
      echo '  ok    без ключа → 403'
    else
      echo "  FAIL  без ключа → $code, ждали 403: ретранслятор не проверяет ключ?"
      root_ok=0
    fi
  fi
  working=$((working + root_ok))
done

if ((total == 0)); then
  echo 'TG_API_ROOTS пуст.' >&2
  exit 2
fi
echo "Итог: работают $working из $total."
((working == total))
