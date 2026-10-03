#!/usr/bin/env bash
# Подготовка сервера окружения tema (infra/deploy/README.md, «Подготовка сервера», шаги 1–5):
# Docker CE + compose, daemon.json (зеркало Docker Hub, userland-proxy off, ротация логов), sops,
# пользователь deploy в группе docker, /opt/tema/<env>, ключ age в /etc/tema/age.key, swap 2 ГБ,
# ufw (22, 80, 443/tcp+udp; 10050 — только агенту Timeweb), sshd — вход только по ключу.
# Идемпотентно. Запуск с рабочей машины (ключ уже должен быть в /root/.ssh/authorized_keys):
#   ssh root@<IP> 'bash -s <staging|prod>' < infra/deploy/prepare-server.sh
# После запуска: приватный ключ age (/etc/tema/age.key) — в менеджер паролей, публичный
# (печатается в конце) — в .sops.yaml (infra/secrets/README.md).
# Существующий CI-ключ deploy сохраняется при первом и повторном bootstrap.
# Функцию можно импортировать для проверки без запуска установки пакетов.
merge_authorized_keys() {
  local destination="${1:?authorized_keys destination}" source="${2:?authorized_keys source}"
  local owner="${3:?owner}" group="${4:?group}" merged
  local -a input_files=()
  [[ ! -f "$destination" ]] || input_files+=("$destination")
  [[ ! -f "$source" ]] || input_files+=("$source")
  if [[ ${#input_files[@]} -eq 0 ]]; then
    printf 'Нет публичных SSH-ключей для deploy; bootstrap остановлен.\n' >&2
    return 1
  fi
  merged=$(mktemp "$(dirname "$destination")/.authorized_keys.XXXXXX") || return 1
  if ! awk 'NF && !seen[$0]++ { print }' "${input_files[@]}" > "$merged" ||
     ! ssh-keygen -lf "$merged" >/dev/null 2>&1; then
    rm -f "$merged"
    printf 'Не удалось проверить публичные SSH-ключи; существующий файл сохранён.\n' >&2
    return 1
  fi
  if ! chown "$owner:$group" "$merged" || ! chmod 600 "$merged" ||
     ! mv -f "$merged" "$destination"; then
    rm -f "$merged"
    return 1
  fi
}

# При source доступна только функция выше. bash -s остаётся поддержан.
if [[ "${BASH_SOURCE[0]:-$0}" != "$0" ]]; then
  return 0
fi

set -euo pipefail
ENV_NAME="${1:-}"
case "$ENV_NAME" in
  staging|prod) ;;
  *) printf 'Использование: prepare-server.sh <staging|prod>\n' >&2; exit 1 ;;
esac
if [[ "$EUID" -ne 0 ]]; then
  printf 'Для подготовки сервера требуется root.\n' >&2
  exit 1
fi
# Скрипт использует Ubuntu apt и закреплённый бинарник SOPS linux.amd64.
# shellcheck source=/dev/null
. /etc/os-release
if [[ "${ID:-}" != ubuntu || "$(uname -m)" != x86_64 ]]; then
  printf 'Поддерживается Ubuntu x86_64; установка не начата.\n' >&2
  exit 1
fi
export DEBIAN_FRONTEND=noninteractive
log() { printf '[prep %s] %s\n' "$ENV_NAME" "$*"; }

log "пакеты"
apt-get -o DPkg::Lock::Timeout=600 update -qq
apt-get -o DPkg::Lock::Timeout=600 install -y -qq ca-certificates curl gnupg age jq ufw util-linux coreutils unattended-upgrades >/dev/null

if ! command -v docker >/dev/null; then
  log "Docker CE"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL --connect-timeout 15 --max-time 120 --retry 2 https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  # shellcheck source=/dev/null
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get -o DPkg::Lock::Timeout=600 update -qq
  apt-get -o DPkg::Lock::Timeout=600 install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
fi

log "daemon.json"
install -d -m 755 /etc/docker
cat > /etc/docker/daemon.json <<'JSON'
{
  "registry-mirrors": ["https://mirror.gcr.io"],
  "userland-proxy": false,
  "log-driver": "json-file",
  "log-opts": { "max-size": "20m", "max-file": "5" },
  "live-restore": true
}
JSON
systemctl restart docker
systemctl enable --quiet docker

# sops закреплён по версии и sha256 (сверено с официальным checksums.txt релиза). Ассеты релизов
# GitHub (release-assets.githubusercontent.com) доступны из РФ не со всех адресов: если скачать
# не удалось, скрипт берёт заранее положенный /tmp/sops, например скопированный с другого сервера:
#   ssh root@<сервер с sops> 'cat /usr/local/bin/sops' | ssh root@<этот сервер> 'cat > /tmp/sops'
SOPS_VERSION=v3.13.3
SOPS_SHA256=e5bec3346a873ae91d871550f3e698c1aad962aff462a080e40f25fde17fef6b
if ! command -v sops >/dev/null; then
  log "sops ${SOPS_VERSION}"
  if ! [[ -s /tmp/sops ]]; then
    curl -fsSL --connect-timeout 15 --max-time 180 --retry 2 -o /tmp/sops \
      "https://github.com/getsops/sops/releases/download/${SOPS_VERSION}/sops-${SOPS_VERSION}.linux.amd64" ||
      {
        rm -f /tmp/sops
        log "ОШИБКА: не скачать sops с GitHub. Положите бинарник в /tmp/sops (см. комментарий в скрипте) и запустите снова."
        exit 1
      }
  fi
  echo "${SOPS_SHA256}  /tmp/sops" | sha256sum -c --quiet - ||
    { log "ОШИБКА: sha256 /tmp/sops не совпадает с ${SOPS_VERSION} — файл удалён"; rm -f /tmp/sops; exit 1; }
  install -m 755 /tmp/sops /usr/local/bin/sops
  rm -f /tmp/sops
fi

log "пользователь deploy"
id deploy >/dev/null 2>&1 || useradd -m -s /bin/bash deploy
usermod -aG docker deploy
install -d -m 700 -o deploy -g deploy /home/deploy/.ssh
merge_authorized_keys /home/deploy/.ssh/authorized_keys /root/.ssh/authorized_keys deploy deploy
install -d -m 755 /opt/tema
install -d -o deploy -g deploy "/opt/tema/${ENV_NAME}" "/opt/tema/${ENV_NAME}/releases"

log "ключ age"
install -d -m 750 -o root -g deploy /etc/tema
[[ -f /etc/tema/age.key ]] || age-keygen -o /etc/tema/age.key 2>/dev/null
chown root:deploy /etc/tema/age.key
chmod 440 /etc/tema/age.key

if ! swapon --show | grep -q .; then
  log "swap 2 ГБ"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap -q /swapfile
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

log "ufw"
ufw default deny incoming >/dev/null
ufw default allow outgoing >/dev/null
ufw allow 22/tcp >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null
ufw allow 443/udp >/dev/null
# Агент мониторинга Timeweb: только с адресов из его конфига (Server=).
for ip in $(sed -n 's/^Server=//p' /etc/zabbix/zabbix_agentd.conf 2>/dev/null | tr ',' ' '); do
  ufw allow from "$ip" to any port 10050 proto tcp >/dev/null
done
ufw logging off >/dev/null
ufw --force enable >/dev/null

log "sshd: вход только по ключу"
cat > /etc/ssh/sshd_config.d/00-tema-hardening.conf <<'CONF'
# tema (infra/deploy/README.md, «Подготовка сервера»): вход только по ключу.
# Файл 00-… читается раньше 50-cloud-init.conf, а sshd берёт первое значение.
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
X11Forwarding no
CONF
sshd -t
systemctl reload ssh

log "итог"
echo "docker: $(docker --version | cut -d, -f1); compose: $(docker compose version --short); sops: $(sops --version 2>/dev/null | head -1)"
echo "ufw: $(ufw status | head -1)"
echo "sshd: $(sshd -T | grep -E '^(passwordauthentication|permitrootlogin) ' | tr '\n' ' ')"
echo "swap: $(swapon --show --noheadings | awk '{print $3}')"
echo "age public key (${ENV_NAME}): $(age-keygen -y /etc/tema/age.key)"
