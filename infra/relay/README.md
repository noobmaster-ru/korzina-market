# Ретранслятор Bot API (VPS в Нидерландах)

Этап 0.4, PLAN §4 (принцип 2), §13.2, §15, §18 п.1, §20.

С российских VPS `api.telegram.org` массово недоступен, поэтому бот работает через long polling с `apiRoot` = ретранслятор:

```
бот (VPS в РФ) ──HTTPS, IP allowlist + X-Relay-Key──► tg-relay.<domain> (Caddy, VPS в NL) ──► api.telegram.org
```

На NL-машине работает только Caddy. Он ничего не логирует и не хранит, кроме TLS-сертификатов. Запасной ретранслятор ставится у другого провайдера из тех же файлов.

## Файлы

| Файл | Что это |
|---|---|
| `Caddyfile` | Конфиг Caddy: маршруты, доступ, логи выключены |
| `compose.yaml` | Контейнер Caddy (образ закреплён по digest, read-only, `network_mode: host`, `logging: none`) |
| `.env.example` | Шаблон переменных сервера: `RELAY_DOMAIN`, `RELAY_ALLOW_IPS`, `RELAY_KEY` |
| `check.sh` | Проверка всех корней из `TG_API_ROOTS`, запускается **на VPS в РФ** |
| `test/run.sh` | Локальная проверка на Docker: доступ, заголовки, отсутствие токена в выводе |

## Как обрабатываются запросы

| Запрос | Ответ |
|---|---|
| `GET /healthz` с любого IP | `204`, без проксирования (для внешнего uptime и контроля сертификата) |
| IP не из `RELAY_ALLOW_IPS`, или нет `X-Relay-Key`, или ключ неверный | `403`, пустое тело |
| `/bot…` и `/file/bot…` с разрешённого IP с верным ключом | проксируется в `https://api.telegram.org`, `Host: api.telegram.org`; `X-Relay-Key` и `X-Forwarded-*` вырезаются |
| Любой другой путь с разрешённого IP с ключом | `404` |
| `Host` не совпадает с SNI | `421` (`strict_sni_host`) |
| Чужой SNI или обращение по IP | TLS-рукопожатие не проходит: для чужих имён сертификата нет |

Пустой `RELAY_KEY` ломает разбор конфига, то есть доступ закрывается, а не открывается. Кроме того, `compose.yaml` не запустится без всех трёх переменных.

## Почему токена нет в логах

Токен бота передаётся в URI (`/bot<token>/getMe`). Защита многоуровневая:

1. **Caddy.** `log default { output discard }` отбрасывает все логгеры Caddy: ошибки `reverse_proxy` (в них есть URI), TLS/ACME и логгер net/http. Access log не включён. Admin API выключен (`admin off`). `persist_config off` нужен, иначе адаптированный конфиг вместе с `RELAY_KEY` лёг бы в `/config/caddy/autosave.json`.
2. **Docker.** `logging.driver: none`: stdout и stderr контейнера нигде не сохраняются, а dual-logging-кэш для `none` не создаётся (проверено на Docker 29.7). Этот уровень обязателен: сторонние Go-пакеты, которые пишут через стандартный `log`, обходят `discard`. В тесте это видно на двух сообщениях truststore при внутреннем CA. На пути запроса таких мест тест не нашёл: проверены битые и оборванные запросы, 502, мусор HTTP/2 и чужой SNI.
3. **Хост.** Трафик зашифрован TLS, поэтому journald и ufw URI не видят. `ufw logging off`, journald можно перевести в RAM (см. ниже).

Никогда не делайте следующего:
- не добавляйте `log` в Caddyfile;
- не запускайте `docker compose up` без `-d`: в режиме attach stdout идёт в терминал;
- не снимайте трафик (`tcpdump`, mitm);
- не вставляйте настоящий токен в команды на NL-сервере: он останется в истории shell.

## Требования к VPS

- 1 vCPU, 1 ГБ RAM, 10 ГБ диска, публичный IPv4. ОС: Debian 12/13 или Ubuntu 24.04.
- Нидерланды, провайдер с хорошей связностью с РФ. Запасной ретранслятор — у **другого** провайдера и желательно в другой стране (например, в Казахстане): ТСПУ может фильтровать подсети отдельных хостеров (PLAN §20).
- На машине только этот ретранслятор. CI здесь не запускаем (PLAN §13.2).
- Сразу после получения машины проверьте (PLAN §13.2):
  - с NL: `curl -sS -o /dev/null -w '%{http_code}\n' https://api.telegram.org/` → `302`;
  - с VPS в РФ: `curl -sS -o /dev/null -m 10 -w '%{http_code}\n' -k https://<IP NL>/` → любой ответ или TLS-ошибка, но не таймаут. Проверку делайте после запуска Caddy; до него — `nc -vz -w 10 <IP NL> 22`.

## DNS

- `A tg-relay.<domain> → IP NL`, TTL 300. Домен — [уточнить].
- AAAA-запись не заводите, пока IPv6 VPS в РФ не добавлен в `RELAY_ALLOW_IPS`. Иначе бот может прийти по IPv6 и получить 403.
- Запасному ретранслятору — отдельное имя, например `tg-relay-kz.<domain>` [уточнить].

## Подготовка сервера

1. **SSH.** Вход только по ключу: `PasswordAuthentication no`, `PermitRootLogin prohibit-password`. Включите `unattended-upgrades`.
2. **Firewall (ufw).**
   ```sh
   sudo ufw default deny incoming
   sudo ufw default allow outgoing
   sudo ufw allow from <IP администратора> to any port 22 proto tcp   # или: sudo ufw limit 22/tcp
   sudo ufw allow 443/tcp
   sudo ufw allow 80/tcp
   sudo ufw logging off
   sudo ufw enable
   ```
   **Почему 443 и 80 открыты всем, а allowlist работает в Caddy.** Let's Encrypt проверяет домен с многих своих адресов, заранее они неизвестны. Поэтому allowlist применяется к HTTP-маршрутам, а не к порту:
   - **TLS-ALPN-01** проходит на :443 на этапе TLS-рукопожатия, до маршрутов, и allowlist ему не мешает.
   - **HTTP-01** — запасной путь. Постоянно :80 никто не слушает (`auto_https disable_redirects`): certmagic открывает порт только на время проверки.

   Варианты:
   - закрыть 80: выпуск останется только через TLS-ALPN-01, обычно этого хватает;
   - закрыть 443 для всех, кроме IP в РФ: возможно только с DNS-01, а для него нужна сборка Caddy с DNS-плагином провайдера. По умолчанию так не делаем.

   UDP 443 не нужен: HTTP/3 выключен.
   `network_mode: host` выбран потому, что опубликованные порты Docker обходят правила ufw, а через docker-proxy Caddy мог бы видеть IP шлюза вместо IP клиента.
3. **journald в RAM** (по желанию, в духе «NL ничего не хранит»):
   ```sh
   sudo mkdir -p /etc/systemd/journald.conf.d
   printf '[Journal]\nStorage=volatile\nRuntimeMaxUse=50M\n' | sudo tee /etc/systemd/journald.conf.d/volatile.conf
   sudo systemctl restart systemd-journald
   ```
4. **Docker** — по официальной инструкции (apt-репозиторий Docker) или `curl -fsSL https://get.docker.com | sh`. Проверка: `docker compose version`.

## Развёртывание

```sh
# с рабочей машины
ssh <user>@<IP NL> 'sudo mkdir -p /opt/tema-relay && sudo chown $USER /opt/tema-relay'
scp infra/relay/Caddyfile infra/relay/compose.yaml infra/relay/.env.example <user>@<IP NL>:/opt/tema-relay/

# на NL-сервере
cd /opt/tema-relay
cp .env.example .env && chmod 600 .env
openssl rand -hex 32          # → RELAY_KEY; этот же ключ → TG_RELAY_SECRET в секретах РФ (sops)
nano .env                     # RELAY_DOMAIN, RELAY_ALLOW_IPS, RELAY_KEY
docker compose config -q      # проверка переменных. Без -q команда печатает ключ!
docker compose run --rm caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker compose up -d
```

Сертификат выпускается за несколько секунд. Проверка с любой машины (например, с ноутбука):

```sh
curl -sS -o /dev/null -w '%{http_code}\n' https://tg-relay.<domain>/healthz              # 204
curl -sS -o /dev/null -w '%{http_code}\n' https://tg-relay.<domain>/bot1:x/getMe         # 403: IP не в allowlist
```

Настройте внешний uptime-монитор на `https://tg-relay.<domain>/healthz` (ожидать 204) и включите в нём оповещение о сроке сертификата. Логов нет, поэтому сбой продления иначе заметен только по ошибкам бота.

**Обновление Caddy.**
1. Поменяйте `image` в `compose.yaml`: тег и digest (`docker buildx imagetools inspect caddy:<версия>-alpine`).
2. Локально прогоните `infra/relay/test/run.sh`.
3. Скопируйте файл на сервер и выполните `docker compose up -d`.

**Смена ключа.** Одновременно поменяйте `RELAY_KEY` на всех ретрансляторах (`docker compose up -d`) и `TG_RELAY_SECRET` в РФ (перезапуск бота). Пока значения расходятся, бот получает 403.

## Настройка на стороне РФ

- `TG_API_ROOTS=https://tg-relay.<domain>,https://tg-relay-kz.<domain>`. Порядок = приоритет. Без `/` на конце: grammY отвергает `apiRoot` со слэшем.
- `TG_RELAY_SECRET` = `RELAY_KEY`. Переменная одна, поэтому ключ одинаковый на всех ретрансляторах.
- **Заголовок в grammY 1.46 добавляется обёрткой `client.fetch`, а не через `baseFetchConfig`.** Тип `baseFetchConfig` — `Omit<RequestInit, "method" | "headers" | "body">`, а заголовки запроса grammY формирует сам. Скачивание файлов (`<root>/file/bot<token>/<file_path>`) тоже должно идти с заголовком. На `https://api.telegram.org` заголовок не отправлять.
- Выбор живого корня (getMe с заголовком, health-check) делает пул в `packages/telegram`.

## Проверка по PLAN §18 п.1

### 1. getMe через ретранслятор отвечает 200 (на VPS в РФ)

```sh
infra/relay/check.sh /path/to/.env                               # расшифрованный env бота
sops exec-env <файл секретов> 'infra/relay/check.sh'             # или без расшифровки на диск
```

Ожидаемый вывод:

```
Корень 1: https://tg-relay.<domain> (ретранслятор)
  ok    getMe → 200 за 0.08 с, @<имя_бота>
  ok    без ключа → 403
Корень 2: https://tg-relay-kz.<domain> (ретранслятор)
  ok    getMe → 200 за 0.12 с, @<имя_бота>
  ok    без ключа → 403
Итог: работают 2 из 2.
```

Код выхода: 0 — все корни работают, 1 — хотя бы один нет. Токен и ключ не печатаются и не попадают в аргументы процессов. Прокси из окружения игнорируется, потому что бот его тоже не использует.

### 2. В логах NL нет токена (на NL-сервере)

Сначала дайте боту поработать (`/start`, несколько сообщений) и прогоните `check.sh`. Токен целиком не вводите: ищите по шаблону любого токена.

```sh
docker inspect tema-relay-caddy-1 --format '{{.HostConfig.LogConfig.Type}}'   # none
docker logs tema-relay-caddy-1              # Error … configured logging driver does not support reading
sudo journalctl --no-pager | grep -cE 'bot[0-9]{5,}:[A-Za-z0-9_-]{30,}'        # 0
sudo grep -rElsI 'bot[0-9]{5,}:[A-Za-z0-9_-]{30,}' \
  /var/log /var/lib/docker/containers /var/lib/docker/volumes /opt/tema-relay /root /home   # пусто
```

### 3. Переключение на запасной ретранслятор работает

1. На VPS в РФ имитируйте блокировку основного, как это сделал бы ТСПУ:
   ```sh
   sudo iptables -I OUTPUT -d <IP NL> -p tcp --dport 443 -j REJECT
   ```
2. Запустите `check.sh`: основной корень — `FAIL`, запасной — `ok`, код выхода 1.
3. Проверьте, что бот продолжает отвечать на `/start`. В метриках или логах бота в РФ активным должен стать запасной корень (как это видно, зависит от пула в `packages/telegram`).
4. Снимите блокировку и убедитесь, что основной корень снова `ok`:
   ```sh
   sudo iptables -D OUTPUT -d <IP NL> -p tcp --dport 443 -j REJECT
   ```

Другой вариант — остановить основной ретранслятор на NL (`docker compose stop`) и потом запустить (`docker compose up -d`).

## Запасной ретранслятор

Те же `Caddyfile`, `compose.yaml` и `.env`: тот же `RELAY_KEY` и `RELAY_ALLOW_IPS`, свой `RELAY_DOMAIN` (например, `tg-relay-kz.<domain>`). Сервер готовится по тем же шагам. Затем его URL добавляется вторым в `TG_API_ROOTS`, после чего нужно выполнить проверки 1–3 выше. На запасном отдельно проверьте, что с него доступен `api.telegram.org`, а он сам доступен с VPS в РФ.

## Диагностика без логов

- Состояние: `docker compose ps`, `docker inspect tema-relay-caddy-1 --format '{{.State.Status}} {{.RestartCount}}'`.
- Конфиг: `docker compose run --rm caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile`.
- Сертификат (с любой машины): `openssl s_client -connect tg-relay.<domain>:443 -servername tg-relay.<domain> </dev/null | openssl x509 -noout -issuer -dates`.
- Маршрут из РФ: `check.sh`; `curl -v https://tg-relay.<domain>/healthz` (URI без токена).
- Если нужны логи выпуска сертификата:
  1. уберите этот корень из `TG_API_ROOTS` в РФ или остановите бота, чтобы через ретранслятор не шли запросы с токеном;
  2. временно замените `output discard` на `output stderr` и запустите `docker compose run --rm caddy` в терминале;
  3. после разбора верните `output discard`, выполните `docker compose up -d`, верните корень.

## Альтернатива: клиентский mTLS (по умолчанию выключен)

PLAN §13.2 допускает mTLS вместо секретного заголовка или вместе с ним. Настройка:

1. На доверенной машине (не на NL) создайте свой CA и клиентский сертификат для VPS в РФ. Работайте во временном каталоге **вне репозитория**: приватные ключи не должны оказаться рядом с рабочей копией, откуда их легко закоммитить. Блок выполняется в подоболочке `( … )`: `umask 077` (ключи доступны только владельцу) и `cd` не остаются в шелле оператора, а путь к каталогу печатается для следующих шагов. Комментариев внутри блока нет намеренно: интерактивный zsh без `INTERACTIVE_COMMENTS` сломал бы строку с `#`.
   ```sh
   (
     umask 077
     d="$(mktemp -d)" && cd "$d" || exit 1
     openssl req -x509 -newkey ed25519 -nodes -days 3650 -subj /CN=tema-relay-ca -keyout ca.key -out client-ca.pem &&
     openssl req -newkey ed25519 -nodes -subj /CN=tema-bot -keyout bot.key -out bot.csr &&
     openssl x509 -req -in bot.csr -CA client-ca.pem -CAkey ca.key -CAcreateserial -days 825 -out bot.crt &&
     echo "каталог с ключами: $d"
   )
   ```
   Каталог пока **не удаляйте**: из него берутся файлы для шагов ниже.
2. Скопируйте `client-ca.pem` из этого каталога на NL-сервер в `/opt/tema-relay/`, рядом с Caddyfile (в репозиторий его не кладём), и выставьте ему права `644`. Сертификат CA не секретен, а из-за `umask 077` он создан с правами `600`: root в контейнере без capabilities (`cap_drop: [ALL]`) не прочитает такой файл чужого владельца. Смонтируйте его в `compose.yaml` (`./client-ca.pem:/etc/caddy/client-ca.pem:ro`) и добавьте в блок сайта (синтаксис проверен `caddy validate` 2.11.4):
   ```caddyfile
   tls {
   	client_auth {
   		mode require_and_verify
   		trust_pool file /etc/caddy/client-ca.pem
   	}
   }
   ```
3. Вынесите ключи: `ca.key` — офлайн (менеджер паролей или носитель без сети), `bot.key` и `bot.crt` — в sops (`scripts/secrets.sh edit <env>`). Только после этого удалите каталог — путь из вывода шага 1: `rm -rf -- <каталог с ключами>`. `client-ca.pem` и `bot.csr` секретов не содержат, но и хранить их там незачем: копия CA уже на NL.
4. Выпуск сертификата при mTLS надёжнее вести через HTTP-01 (порт 80 открыт): клиентская аутентификация на :443 может мешать TLS-ALPN-01. [проверить при включении]
5. На стороне бота. grammY в Node по умолчанию ходит через node-fetch с `https.Agent`, поэтому сертификат передаётся так: `client.baseFetchConfig.agent = new https.Agent({ keepAlive: true, cert, key })`. Если `client.fetch` заменён на встроенный `fetch` Node, нужен undici-`dispatcher` с `connect: { cert, key }`. [проверить на Node 24, PLAN §13.2]

## Локальная проверка

```sh
infra/relay/test/run.sh                 # Docker и jq; порт 127.0.0.1:28443, подсеть 10.251.77.0/24
infra/relay/test/run.sh --no-telegram   # без этапа с настоящим api.telegram.org
RELAY_TEST_HTTPS_PROXY=http://… infra/relay/test/run.sh   # если Telegram недоступен напрямую (машина в РФ)
```

Скрипт поднимает `compose.yaml` с `test/compose.test.yaml` под уникальным именем проекта. Вместо сети хоста используется изолированная сеть, вместо `api.telegram.org` — заглушка `test/stub.mjs`, TLS выдаёт внутренний CA Caddy для `tg-relay.localhost`.

Что проверяется:
- 403 без ключа, с неверным ключом и с чужого IP;
- 404 и 421;
- пересылка пути и `/file/bot…`;
- `X-Relay-Key` и `X-Forwarded-*` не доходят до апстрима;
- `check.sh` с рабочим и мёртвым корнем;
- битые и оборванные запросы с токеном, 502;
- getMe с фейковым токеном через настоящий Telegram → 401;
- отсутствие токена и ключа в выводе Caddy и в `/data`, `/config`, `/tmp`.

За собой скрипт удаляет контейнеры, сеть и том.
