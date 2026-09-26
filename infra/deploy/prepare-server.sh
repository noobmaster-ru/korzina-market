#!/usr/bin/env bash
# Подготовка сервера окружения tema (infra/deploy/README.md, «Подготовка сервера», шаги 1–5):
# Docker CE + compose, daemon.json (зеркало Docker Hub, userland-proxy off, ротация логов), sops,
# пользователь deploy в группе docker, /opt/tema/<env>, ключ age в /etc/tema/age.key, swap 2 ГБ,
# ufw (22, 80, 443/tcp+udp; 10050 — только агенту Timeweb), sshd — вход только по ключу.
# Идемпотентно. Запуск с рабочей машины (ключ уже должен быть в /root/.ssh/authorized_keys):
#   ssh root@<IP> 'bash -s <staging|prod>' < infra/deploy/prepare-server.sh
# После запуска: приватный ключ age (/etc/tema/age.key) — в менеджер паролей, публичный
# (печатается в конце) — в .sops.yaml (infra/secrets/README.md).
set -euo pipefail
ENV_NAME="${1:?staging|prod}"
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
install -m 600 -o deploy -g deploy /root/.ssh/authorized_keys /home/deploy/.ssh/authorized_keys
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
