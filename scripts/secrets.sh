#!/usr/bin/env bash
# Секреты staging и прода: sops + age (PLAN §13.3). Правила шифрования — .sops.yaml.
# Файлы: infra/secrets/<env>.env (dotenv, зашифрован), env ∈ {staging, prod}.
#
# Использование:
#   scripts/secrets.sh edit <env>               открыть в $EDITOR (sops edit); нет файла — создать
#   scripts/secrets.sh decrypt <env> [файл]     расшифровать в stdout или в файл с правами 0600
#   scripts/secrets.sh encrypt <env> <файл>     зашифровать готовый dotenv в infra/secrets/<env>.env
#   scripts/secrets.sh rotate <env>             новый ключ данных + получатели из .sops.yaml
#   scripts/secrets.sh check                    все infra/secrets/*.env зашифрованы (CI)
#
# Для edit, decrypt и rotate нужен приватный ключ окружения: SOPS_AGE_KEY_FILE=<путь>
# или SOPS_AGE_KEY=<ключ>, например из менеджера паролей на время команды.
# Расшифрованные файлы не коммитим и не оставляем на диске (.gitignore ловит .env).
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
SECRETS_DIR="$ROOT/infra/secrets"

die() {
  printf 'secrets: %s\n' "$*" >&2
  exit 1
}

usage() {
  sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
  exit 2
}

# check работает и без sops (в CI его нет), остальным командам он нужен.
need_sops() {
  command -v sops >/dev/null || die 'не найден sops (brew install sops / https://github.com/getsops/sops)'
}

env_file() {
  case "${1:-}" in
  staging | prod) printf '%s/%s.env\n' "$SECRETS_DIR" "$1" ;;
  *) die "окружение должно быть staging или prod, получено «${1:-}»" ;;
  esac
}

# sops ищет .sops.yaml от текущего каталога вверх — работаем из корня репозитория.
cd "$ROOT"

# Файл зашифрован sops: есть метаданные, а каждое значение — ENC[…].
is_encrypted() {
  local file="$1"
  grep -q '^sops_mac=' "$file" || return 1
  grep -q '^sops_version=' "$file" || return 1
  ! grep -Ev '^(sops_[A-Za-z0-9_]+=|[A-Za-z_][A-Za-z0-9_]*=ENC\[|#ENC\[|$)' "$file" | grep -q .
}

cmd="${1:-}"
[[ $# -gt 0 ]] && shift

case "$cmd" in
edit)
  need_sops
  file="$(env_file "${1:-}")"
  sops edit --input-type dotenv --output-type dotenv "${file#"$ROOT"/}"
  ;;
decrypt)
  need_sops
  file="$(env_file "${1:-}")"
  [[ -f "$file" ]] || die "нет файла ${file#"$ROOT"/}"
  if [[ -n "${2:-}" ]]; then
    out="$2"
    [[ -e "$out" ]] && die "$out уже существует — не перезаписываю"
    (umask 077 && sops decrypt --input-type dotenv --output-type dotenv "$file" >"$out") ||
      {
        rm -f -- "$out"
        die 'расшифровка не удалась'
      }
    printf 'secrets: расшифровано в %s — удалите файл после использования\n' "$out" >&2
  else
    sops decrypt --input-type dotenv --output-type dotenv "$file"
  fi
  ;;
encrypt)
  need_sops
  file="$(env_file "${1:-}")"
  plain="${2:-}"
  [[ -f "$plain" ]] || die 'укажите путь к расшифрованному dotenv-файлу'
  [[ -e "$file" ]] && die "${file#"$ROOT"/} уже есть — используйте edit"
  mkdir -p "$SECRETS_DIR"
  # --filename-override: правило из .sops.yaml выбирается по целевому пути, а не по исходному.
  sops encrypt --filename-override "${file#"$ROOT"/}" \
    --input-type dotenv --output-type dotenv "$plain" >"$file.tmp" ||
    {
      rm -f -- "$file.tmp"
      die 'шифрование не удалось'
    }
  mv -- "$file.tmp" "$file"
  printf 'secrets: записан %s. Исходный файл %s удалите сами.\n' "${file#"$ROOT"/}" "$plain" >&2
  ;;
rotate)
  need_sops
  file="$(env_file "${1:-}")"
  [[ -f "$file" ]] || die "нет файла ${file#"$ROOT"/}"
  # Сначала новый ключ данных, затем получатели из .sops.yaml (после смены ключа age).
  # Обоим шагам хватает текущего приватного ключа: новый нужен только для проверки.
  sops rotate --in-place --input-type dotenv --output-type dotenv "${file#"$ROOT"/}"
  sops updatekeys --yes --input-type dotenv "${file#"$ROOT"/}"
  printf 'secrets: %s перешифрован. Ключи сервисов (токены, пароли) меняются отдельно.\n' \
    "${file#"$ROOT"/}" >&2
  ;;
check)
  status=0
  shopt -s nullglob
  for file in "$SECRETS_DIR"/*.env; do
    if is_encrypted "$file"; then
      printf 'ok        %s\n' "${file#"$ROOT"/}"
    else
      printf 'ОТКРЫТЫЙ  %s — не зашифрован sops\n' "${file#"$ROOT"/}" >&2
      status=1
    fi
  done
  exit "$status"
  ;;
*) usage ;;
esac
