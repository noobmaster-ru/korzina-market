# Образы прода и staging (PLAN §13.1, §13.3). Контекст сборки — корень репозитория.
#
#   Backend: docker build -f infra/docker/Dockerfile --target api    --build-arg APP=api    .
#            (то же для bot и worker: --target bot --build-arg APP=bot и т. д.)
#   Caddy:   docker build -f infra/docker/Dockerfile --target caddy .
#
# Базовые образы задаются аргументами, чтобы CI брал их через зеркало с авторизованным
# pull (§13.3): например, NODE_IMAGE=mirror.gcr.io/library/node:24-alpine.
# Строки `# syntax=` нет намеренно: встроенного фронтенда BuildKit хватает (cache mounts,
# COPY --parents), а внешний пришлось бы тянуть с Docker Hub, что из РФ ненадёжно.

ARG NODE_IMAGE=node:24-alpine
ARG CADDY_IMAGE=caddy:2.11-alpine
ARG CADDY_BUILDER_IMAGE=caddy:2.11-builder-alpine

# ─── pnpm ────────────────────────────────────────────────────────────────────
# Версия pnpm — из packageManager корневого package.json через corepack (он есть в Node 24,
# из Node 25+ его убрали). pnpm 12 — нативный бинарь: corepack скачивает его при первом
# вызове, поэтому `pnpm --version` здесь прогревает слой.
FROM ${NODE_IMAGE} AS pnpm
ENV COREPACK_HOME=/corepack \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
WORKDIR /repo
COPY package.json ./
RUN corepack enable pnpm && corepack install && pnpm --version

# ─── Манифесты workspace ─────────────────────────────────────────────────────
# Установка зависимостей зависит только от lockfile и package.json: слой не пересобирается
# при правках кода. Хранилище pnpm — в кэше BuildKit, в слои не попадает.
FROM pnpm AS deps
COPY --parents pnpm-lock.yaml pnpm-workspace.yaml apps/*/package.json packages/*/package.json ./

# ─── Сборка backend-приложения: api | bot | worker ──────────────────────────
# vite build (SSR) → apps/<app>/dist/main.js: @tema/* в бандле, сторонние пакеты external,
# pnpm deploy --prod ставит их из lockfile в отдельный node_modules.
# Vite при build оставляет пакет external, только если тот разрешается от корня приложения.
# Поэтому каждый сторонний пакет, который импортирует бандл, в том числе через @tema/*
# (kysely и pg из @tema/db, @tma.js/init-data-node из @tema/telegram), объявлен в dependencies
# package.json самого приложения. Забытый пакет попал бы в бандл второй копией, но этого не
# случится молча: плагин forbidBundledDependencies в apps/<app>/vite.config.ts роняет
# `pnpm build` ниже (и в CI) со списком таких пакетов; шаг ci.yml по готовым бандлам — второй рубеж.
# Линкер hoisted (плоский node_modules без симлинков) — страховка для того, что плагин не видит:
# пакетов, которые ищутся только во время работы (import по вычисляемой строке, require.resolve
# внутри зависимостей). Из dist/ виден весь граф зависимостей приложения.
# С pnpm 12.2 deploy не требует injectWorkspacePackages (CHANGELOG pnpm 12.2.0).
FROM deps AS app-build
ARG APP
RUN test -n "${APP}" || { echo 'Нужен --build-arg APP=api|bot|worker' >&2; exit 1; }
RUN --mount=type=cache,id=tema-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store --filter "@tema/${APP}..."
COPY . .
RUN pnpm --filter "@tema/${APP}" build
# --prefer-offline, а не --offline: deploy перечитывает метаданные пакетов, а они лежат в кэше
# метаданных, не в store. С --offline сборка worker падала на pg-boss (ERR_PNPM_NO_OFFLINE_META).
RUN --mount=type=cache,id=tema-pnpm-store,target=/pnpm/store \
    pnpm --filter "@tema/${APP}" deploy --prod --frozen-lockfile --prefer-offline \
      --store-dir /pnpm/store --node-linker hoisted /out \
 && rm -rf /out/dist && cp -R "apps/${APP}/dist" /out/dist

# ─── Рантайм backend ─────────────────────────────────────────────────────────
# Файлы принадлежат root и доступны процессу только на чтение; процесс работает от node.
# Менеджеры пакетов в рантайме не нужны — убираем лишнюю поверхность атаки
# (размер образа от этого не меняется: файлы остаются в слое базового образа).
FROM ${NODE_IMAGE} AS app-runtime
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
      /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
      /usr/local/bin/yarn /usr/local/bin/yarnpkg /opt/yarn-*
ENV NODE_ENV=production \
    NODE_OPTIONS=--enable-source-maps
WORKDIR /app
COPY --from=app-build /out/package.json ./package.json
COPY --from=app-build /out/node_modules ./node_modules
COPY --from=app-build /out/dist ./dist
USER node
CMD ["node", "dist/main.js"]

FROM app-runtime AS api
EXPOSE 3000
# /api/health — liveness для compose (--wait при деплое по одному) и Caddy (§13.1).
# start-interval: на старте проверка раз в секунду, чтобы деплой не ждал полный interval.
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --start-interval=1s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${API_PORT:-3000}/api/health" || exit 1

# bot и worker — без HTTP. Контракт healthcheck: пока процесс здоров, он раз в 15 с обновляет
# mtime файла HEALTH_FILE (bot — runner grammY запущен и не упал, даже если ретранслятор
# недоступен; worker — pg-boss запущен и не остановлен). Файл старше 60 с или его нет —
# контейнер unhealthy. /tmp в compose.prod.yaml — tmpfs, после перезапуска контейнера файла нет.
# По health решает деплой: `compose up --wait` ждёт healthy, иначе откат (infra/deploy/deploy.sh,
# §13.3). start-period с запасом на выбор живого корня Bot API (§13.2) и старт pg-boss.
FROM app-runtime AS bot
ENV HEALTH_FILE=/tmp/tema-health
HEALTHCHECK --interval=15s --timeout=3s --start-period=90s --start-interval=1s --retries=3 \
  CMD test -f "$HEALTH_FILE" && [ $(( $(date +%s) - $(stat -c %Y "$HEALTH_FILE") )) -lt 60 ]

FROM app-runtime AS worker
ENV HEALTH_FILE=/tmp/tema-health
HEALTHCHECK --interval=15s --timeout=3s --start-period=90s --start-interval=1s --retries=3 \
  CMD test -f "$HEALTH_FILE" && [ $(( $(date +%s) - $(stat -c %Y "$HEALTH_FILE") )) -lt 60 ]

# ─── Статика: Mini App + админка + лендинг ──────────────────────────────────
# miniapp: vite build → apps/miniapp/dist + dist/csp-hashes.json (sha256 инлайн-скриптов
# и стилей). Из хешей собирается заголовок CSP §13.1 — в конфиг Caddy он попадает файлом
# /etc/caddy/csp.caddy, поэтому хеши всегда соответствуют index.html в этом же образе.
# dist/.vite/manifest.json (граф чанков для size-limit) не отдаём.
# admin: vite build → apps/admin/dist (§11). CSP админки — в Caddyfile.prod (nonce стилей
# подставляет директива templates в index.html), хешей не нужно.
FROM deps AS web-build
RUN --mount=type=cache,id=tema-pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --store-dir /pnpm/store \
      --filter "@tema/miniapp..." --filter "@tema/admin..."
COPY . .
RUN pnpm --filter @tema/miniapp --filter @tema/admin build
RUN mkdir -p /out \
 && node infra/docker/caddy/gen-csp.mjs apps/miniapp/dist/csp-hashes.json > /out/csp.caddy \
 && rm -r apps/miniapp/dist/csp-hashes.json apps/miniapp/dist/.vite \
 && cp -R apps/miniapp/dist /out/app \
 && cp -R apps/admin/dist /out/admin \
 && cp -R apps/web/public /out/web

# ─── Caddy с модулем DNS Timeweb ────────────────────────────────────────────
# Сертификаты выпускаются через DNS-01 (API Timeweb DNS): HTTP-01 и TLS-ALPN-01 на части
# подсетей Timeweb не проходят — вторичные валидаторы Let's Encrypt (AWS) до сервера не
# доходят (tcpdump на staging 27.09.2026). Отклонение от §13.1: TLS по-прежнему выпускает
# Caddy, но через DNS. Модуль закреплён по версии, go.sum сверяется с sum.golang.org.
FROM ${CADDY_BUILDER_IMAGE} AS caddy-build
RUN xcaddy build --with github.com/caddy-dns/timeweb@v1.0.1 --output /out/caddy \
 && /out/caddy list-modules | grep -qx dns.providers.timeweb

# ─── Caddy: TLS, статика, reverse proxy ─────────────────────────────────────
# Работает не от root: порты 80/443 открывает sysctl net.ipv4.ip_unprivileged_port_start=0
# в compose. У бинарника из caddy-build file capability нет (у стокового была
# cap_net_bind_service: с cap_drop: ALL ядро отказывает в exec такого файла — EPERM).
FROM ${CADDY_IMAGE} AS caddy
COPY --from=caddy-build /out/caddy /usr/bin/caddy
RUN (setcap -r /usr/bin/caddy 2>/dev/null || true) \
 && addgroup -S -g 10001 tema && adduser -S -D -H -u 10001 -G tema tema \
 && mkdir -p /srv/assets \
 && chown -R tema:tema /data /config /srv/assets
COPY infra/caddy/Caddyfile.prod /etc/caddy/Caddyfile
COPY --from=web-build /out/csp.caddy /etc/caddy/csp.caddy
COPY --from=web-build /out/app /srv/app
COPY --from=web-build /out/admin /srv/admin
COPY --from=web-build /out/web /srv/web
COPY --chmod=755 infra/docker/caddy/entrypoint.sh /usr/local/bin/tema-caddy-entrypoint
# Проверка конфига при сборке: образ с битым Caddyfile не попадёт в registry. Второе условие —
# index.html админки несёт шаблон nonce для templates: без него CSP заблокирует стили antd.
RUN APP_DOMAIN=example.invalid LANDING_HOSTS=example.invalid APP_HOSTS=app.example.invalid \
    ADMIN_HOSTS=admin.example.invalid ACME_EMAIL=ops@example.invalid TIMEWEB_DNS_TOKEN=validate-only \
    S3_UPLOAD_ORIGIN=https://bucket.s3.example.invalid S3_UPLOAD_HOST=bucket.s3.example.invalid \
    caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile \
 && grep -q 'name="csp-nonce" content="{{placeholder' /srv/admin/index.html
USER tema
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --start-interval=1s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:2019/config/ || exit 1
ENTRYPOINT ["tema-caddy-entrypoint"]
