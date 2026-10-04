#!/usr/bin/env python3
"""Зашифрованный дамп managed PostgreSQL → S3 (PLAN §13.4).

Секреты читаются из SOPS JSON; plaintext dump не записывается на диск.
WAL-G/PITR контейнерного кластера этот скрипт не заменяет.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from datetime import datetime, timezone


class BackupError(Exception):
    pass


def load_config(path):
    result = subprocess.run(
        ["sops", "--decrypt", "--input-type", "json", "--output-type", "json", str(path)],
        capture_output=True,
    )
    if result.returncode:
        raise BackupError("Не удалось расшифровать конфигурацию SOPS")
    try:
        config = json.loads(result.stdout)
    except (ValueError, TypeError):
        raise BackupError("Некорректная конфигурация SOPS") from None
    validate_config(config)
    return config


def validate_config(config):
    environment = config.get("environment")
    if environment not in ("stage", "prod"):
        raise BackupError("Окружение должно быть stage или prod")
    if config.get("bucket") != f"{environment}-korzina-pg-dumps":
        raise BackupError("Бакет дампов не соответствует окружению")
    if config.get("endpoint") != "https://s3.twcstorage.ru":
        raise BackupError("Разрешён только S3 Timeweb в РФ")
    postgres = config.get("postgres", {})
    if postgres.get("sslmode") != "verify-full":
        raise BackupError("PostgreSQL требует verify-full")
    for key in ("host", "port", "user", "password", "database", "sslrootcert"):
        if not postgres.get(key):
            raise BackupError(f"Не задан параметр PostgreSQL: {key}")
    if not config.get("access_key") or not config.get("secret_key"):
        raise BackupError("Не заданы ключи S3")
    recipients = config.get("recipients", [])
    if not recipients or any(not re.fullmatch(r"age1[0-9a-z]+", r) for r in recipients):
        raise BackupError("Не заданы корректные получатели age")


def postgres_environment(config):
    env = dict(os.environ)
    # Не наследуем случайные настройки libpq и PGSERVICE из окружения systemd/оператора.
    for key in list(env):
        if key.startswith("PG"):
            del env[key]
    for key, value in config["postgres"].items():
        name = {"database": "PGDATABASE", "password": "PGPASSWORD",
                "host": "PGHOST", "port": "PGPORT", "user": "PGUSER",
                "sslmode": "PGSSLMODE", "sslrootcert": "PGSSLROOTCERT"}.get(key)
        if name:
            env[name] = str(value)
    env["PGCONNECT_TIMEOUT"] = "15"
    return env


def create_s3_client(config):
    import ssl
    import boto3
    from botocore.config import Config
    from botocore.httpsession import URLLib3Session, create_urllib3_context

    # Проверка сертификата остаётся включённой; Timeweb origin стабилен с TLS 1.2.
    def context(_self):
        value = create_urllib3_context()
        value.maximum_version = ssl.TLSVersion.TLSv1_2
        return value
    URLLib3Session._get_ssl_context = context
    return boto3.client(
        "s3", endpoint_url=config["endpoint"], region_name=config.get("region", "ru-1"),
        aws_access_key_id=config["access_key"], aws_secret_access_key=config["secret_key"],
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"},
                      retries={"mode": "standard", "max_attempts": 4},
                      connect_timeout=15, read_timeout=90,
                      request_checksum_calculation="when_required",
                      response_checksum_validation="when_required"),
    )


def encrypted_dump(command, target, recipients, env):
    age_command = ["age", "--encrypt"]
    for recipient in recipients:
        age_command.extend(["--recipient", recipient])
    # stderr не попадает в journal: ошибки libpq могут включать реквизиты подключения.
    with tempfile.TemporaryFile() as dump_error, tempfile.TemporaryFile() as age_error:
        dump = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=dump_error, env=env)
        try:
            with target.open("wb") as output:
                age = subprocess.Popen(age_command, stdin=dump.stdout, stdout=output, stderr=age_error)
                dump.stdout.close()
                age_status = age.wait()
            dump_status = dump.wait()
            if age_status or dump_status:
                raise BackupError("Ошибка pg_dump/pg_dumpall или шифрования age")
            if target.stat().st_size <= 100:
                raise BackupError("Зашифрованный дамп пуст")
        finally:
            if dump.poll() is None:
                dump.kill()
                dump.wait()


def file_sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def upload_verified(client, bucket, key, path):
    digest = file_sha256(path)
    client.upload_file(str(path), bucket, key,
                       ExtraArgs={"ContentType": "application/octet-stream",
                                  "Metadata": {"sha256": digest}})
    # Проверяем полученные байты, а не только ETag (у multipart он не MD5).
    response = client.get_object(Bucket=bucket, Key=key)
    actual = hashlib.sha256()
    with response["Body"] as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            actual.update(chunk)
    if response["ContentLength"] != path.stat().st_size or actual.hexdigest() != digest:
        raise BackupError("Контрольная сумма S3-объекта не совпала")
    return {"key": key, "bytes": path.stat().st_size, "sha256": digest}


def write_metrics(directory, environment, started, success):
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"korzina_backup_{environment}.prom"
    previous = 0
    if path.exists():
        match = re.search(r'korzina_backup_last_success_timestamp_seconds\{[^}]+\} (\d+)',
                          path.read_text())
        if match:
            previous = int(match.group(1))
    finished = int(time.time())
    label = f'{{environment="{environment}",kind="dump"}}'
    values = {"last_success_timestamp_seconds": finished if success else previous,
              "last_run_timestamp_seconds": finished,
              "last_run_success": int(success), "last_duration_seconds": finished - started}
    text = "".join(f"# TYPE korzina_backup_{name} gauge\n"
                   f"korzina_backup_{name}{label} {value}\n" for name, value in values.items())
    with tempfile.NamedTemporaryFile(mode="w", dir=directory, delete=False) as output:
        output.write(text)
        temporary = Path(output.name)
    temporary.chmod(0o644)
    temporary.replace(path)


def backup(config):
    client = create_s3_client(config)
    env = postgres_environment(config)
    timestamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H%M%SZ")
    prefix = f"managed/{config['environment']}/{timestamp}"
    with tempfile.TemporaryDirectory(prefix="korzina-backup-") as directory:
        directory = Path(directory)
        dump = directory / "database.dump.age"
        globals_file = directory / "globals.sql.age"
        encrypted_dump(["pg_dump", "--format=custom", "--compress=zstd:3", "--no-owner", "--no-acl"],
                       dump, config["recipients"], env)
        encrypted_dump(["pg_dumpall", "--globals-only", "--no-role-passwords"],
                       globals_file, config["recipients"], env)
        objects = [upload_verified(client, config["bucket"], f"{prefix}/{path.name}", path)
                   for path in (dump, globals_file)]
        manifest = {"format": 1, "environment": config["environment"], "timestamp": timestamp,
                    "objects": objects, "scope": "full database + globals without role passwords",
                    "postgres_client": subprocess.check_output(["pg_dump", "--version"], text=True).strip()}
        # Манифест публикуется последним: только он обозначает завершённую копию.
        client.put_object(Bucket=config["bucket"], Key=f"{prefix}/manifest.json",
                          Body=json.dumps(manifest).encode(), ContentType="application/json")
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--config", required=True, type=Path)
    parser.add_argument("--metrics-dir", type=Path, default=Path("/var/lib/node_exporter/textfile"))
    args = parser.parse_args()
    started = int(time.time())
    environment = args.config.name.split(".")[0]
    if environment not in ("stage", "prod"):
        parser.error("Имя конфигурации должно быть stage.sops.json или prod.sops.json")
    success = False
    try:
        config = load_config(args.config)
        if config["environment"] != environment:
            raise BackupError("Имя конфигурации не соответствует окружению")
        manifest = backup(config)
        success = True
        print(json.dumps({"status": "ok", "environment": environment, "bucket": config["bucket"],
                          "timestamp": manifest["timestamp"], "bytes": sum(o["bytes"] for o in manifest["objects"])}))
    except BackupError as error:
        print(str(error), file=__import__("sys").stderr)
        return 1
    except Exception:
        # Не выводим исключения boto3/subprocess: они могут содержать секреты.
        print("Резервная копия не выполнена; проверьте PostgreSQL/S3 и конфигурацию", file=__import__("sys").stderr)
        return 1
    finally:
        write_metrics(args.metrics_dir, environment, started, success)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
