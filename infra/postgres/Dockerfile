# check=skip=SecretsUsedInArgOrEnv
# (ложное срабатывание на WALG_LIBSODIUM_KEY_TRANSFORM: это формат ключа, а не сам ключ)
# PostgreSQL 18 + WAL-G для staging/prod (PLAN §13.4: WAL-G, base backup + WAL в S3 РФ, PITR).
# Dev-окружение (infra/compose.yaml) использует чистый postgres:18-alpine — архивация там не нужна.
#
# Сборка: docker build -t tema-postgres infra/postgres  (BuildKit, Docker ≥ 24: ADD --checksum, RUN --mount)
# Параметры и запуск — infra/backup/README.md, восстановление — infra/backup/RESTORE.md.

ARG PG_IMAGE=postgres:18-alpine
# Заполняется BuildKit автоматически (amd64 на VPS, arm64 на Apple Silicon).
ARG TARGETARCH

# ─── WAL-G: фиксированная версия и sha256 архива для каждой архитектуры ─────
# Контрольные суммы сверены с digest ассетов релиза на GitHub.
# Обновление: поменять версию и обе суммы (github.com/wal-g/wal-g/releases).
# Сборка под Ubuntu 22.04 (glibc 2.35): на Alpine запускается через gcompat.
# Сборки 24.04 не берём — там могут появиться символы glibc 2.38+, которых нет в gcompat.
FROM scratch AS walg-amd64
ADD --checksum=sha256:4f03ee4679db7f660bfd1b2b8291ac5df247cd2ec48074b60c112f4897299f24 \
    https://github.com/wal-g/wal-g/releases/download/v3.0.9/wal-g-pg-22.04-amd64.tar.gz /wal-g.tar.gz

FROM scratch AS walg-arm64
ADD --checksum=sha256:20191a37ad091a880c25f4cc907e6f0deb7f12bdd8a53fd62dbc7fcbf2eac712 \
    https://github.com/wal-g/wal-g/releases/download/v3.0.9/wal-g-pg-22.04-aarch64.tar.gz /wal-g.tar.gz

FROM walg-${TARGETARCH} AS walg

FROM ${PG_IMAGE}

# gcompat — слой совместимости с glibc для бинаря WAL-G;
# age — шифрование pg_dump открытым ключом (PLAN §13.1: «pg_dump | age»).
RUN apk add --no-cache gcompat age

RUN --mount=type=bind,from=walg,source=/wal-g.tar.gz,target=/tmp/wal-g.tar.gz \
    tar -xzf /tmp/wal-g.tar.gz -C /tmp \
    && install -m 0755 /tmp/wal-g-pg-* /usr/local/bin/wal-g \
    && rm -f /tmp/wal-g-pg-* \
    && wal-g --version

COPY --chmod=0755 bin/ /usr/local/bin/

# Значения по умолчанию, не секреты. Ключи и адреса S3 приходят через env (sops, PLAN §13.3).
ENV PG_WAL_ARCHIVE=on \
    PG_ARCHIVE_TIMEOUT=60 \
    WALG_COMPRESSION_METHOD=zstd \
    WALG_LIBSODIUM_KEY_TRANSFORM=hex \
    WALG_PREVENT_WAL_OVERWRITE=true \
    AWS_S3_FORCE_PATH_STYLE=true

ENTRYPOINT ["tema-pg-entrypoint"]
CMD ["postgres"]
