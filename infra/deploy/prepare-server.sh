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
apt-get update -qq
apt-get install -y -qq ca-certificates curl gnupg age jq ufw util-linux coreutils unattended-upgrades >/dev/null

if ! command -v docker >/dev/null; then
  log "Docker CE"
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  # shellcheck source=/dev/null
  . /etc/os-release
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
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

if ! command -v sops >/dev/null; then
  log "sops"
  ver="$(curl -fsSL https://api.github.com/repos/getsops/sops/releases/latest | jq -r .tag_name)"
  base="https://github.com/getsops/sops/releases/download/${ver}"
  tmp="$(mktemp -d)"
  curl -fsSLo "$tmp/sops-${ver}.linux.amd64" "$base/sops-${ver}.linux.amd64"
  curl -fsSLo "$tmp/checksums.txt" "$base/sops-${ver}.checksums.txt"
  (cd "$tmp" && grep " sops-${ver}.linux.amd64\$" checksums.txt | sha256sum -c --quiet -)
  install -m 755 "$tmp/sops-${ver}.linux.amd64" /usr/local/bin/sops
  rm -rf "$tmp"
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
