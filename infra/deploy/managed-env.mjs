// PLAN §13.1/13.3: локальные STAGE_/PROD_ поля → канонические ключи SOPS.
// CLI по умолчанию выводит только метаданные. --dotenv предназначен для pipe в SOPS,
// никогда не перенаправляйте его в обычный файл и не запускайте с shell tracing.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';

const encodeCredential = (value) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

export function registryEnv(values, environment) {
  if (!['staging', 'prod'].includes(environment)) throw new Error('Окружение: staging | prod');
  const prefix = environment === 'prod' ? 'PROD' : 'STAGE';
  const expectedHost = `${environment === 'prod' ? 'prod' : 'stage'}-korzina-registry.registry.twcstorage.ru`;
  const registry = values[`${prefix}_REGISTRY`];
  const username = values[`${prefix}_REGISTRY_USERNAME`];
  const token = values[`${prefix}_REGISTRY_TOKEN`] || values[`${prefix}_REGISTRY_PASSWORD`];
  if (!registry || !username || !token) throw new Error('Нужны адрес, username и token registry');
  if (!/^[a-z0-9.-]+(\/[a-z0-9._-]+)*$/.test(registry) || registry.split('/')[0] !== expectedHost)
    throw new Error('Registry не соответствует окружению или имеет неверный формат');
  return {
    REGISTRY: registry.includes('/') ? registry : `${registry}/korzina`,
    REGISTRY_USERNAME: username,
    REGISTRY_PASSWORD: token,
  };
}

export function managedEnv(values, environment) {
  if (!['staging', 'prod'].includes(environment)) throw new Error('Окружение: staging | prod');
  const prefix = environment === 'prod' ? 'PROD' : 'STAGE';
  const need = (key) => {
    const value = values[key];
    if (!value) throw new Error(`Не задан ${key}`);
    return value;
  };
  // Отдельные поля имеют приоритет: старый URL может остаться после правки .env.
  let databaseUrl = values[`${prefix}_DATABASE_URL`];
  if (Object.keys(values).some((key) => key.startsWith(`${prefix}_POSTGRESQL_`))) {
    const host = need(`${prefix}_POSTGRESQL_HOST`);
    const port = need(`${prefix}_POSTGRESQL_PORT`);
    if (!/^[a-zA-Z0-9.-]+$/.test(host) || !/^\d+$/.test(port) || +port < 1 || +port > 65535)
      throw new Error(`${prefix}_POSTGRESQL_HOST/PORT: неверный адрес`);
    const user = encodeCredential(need(`${prefix}_POSTGRESQL_USER`));
    const password = encodeCredential(need(`${prefix}_POSTGRESQL_PASSWORD`));
    const dbname = encodeCredential(need(`${prefix}_POSTGRESQL_DBNAME`));
    databaseUrl = `postgres://${user}:${password}@${host}:${port}/${dbname}`;
  }
  if (!databaseUrl) databaseUrl = need(`${prefix}_DATABASE_URL`);
  const database = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(database.protocol)) {
    throw new Error('DATABASE_URL: ожидается postgres:// или postgresql://');
  }
  if (
    !database.username ||
    !database.password ||
    !database.pathname ||
    database.pathname === '/' ||
    database.hash
  )
    throw new Error('DATABASE_URL: нужны credentials, имя БД и URI-кодирование');
  database.username = encodeCredential(decodeURIComponent(database.username));
  database.password = encodeCredential(decodeURIComponent(database.password));
  let valkeyUrl = values[`${prefix}_VALKEY_URL`];
  if (!valkeyUrl) {
    const tls = values[`${prefix}_REDIS_TLS`] || 'false';
    if (!['true', 'false'].includes(tls)) throw new Error(`${prefix}_REDIS_TLS: true | false`);
    const host = need(`${prefix}_REDIS_HOST`);
    const port = need(`${prefix}_REDIS_PORT`);
    if (!/^[a-zA-Z0-9.-]+$/.test(host) || !/^\d+$/.test(port) || +port < 1 || +port > 65535) {
      throw new Error(`${prefix}_REDIS_HOST/PORT: неверный адрес`);
    }
    const username = encodeCredential(values[`${prefix}_REDIS_USERNAME`] || '');
    const password = encodeCredential(need(`${prefix}_REDIS_PASSWORD`));
    valkeyUrl = `${tls === 'true' ? 'rediss' : 'redis'}://${username}:${password}@${host}:${port}/0`;
  }
  const valkey = new URL(valkeyUrl);
  if (!['redis:', 'rediss:'].includes(valkey.protocol))
    throw new Error('VALKEY_URL: redis:// | rediss://');
  const expected =
    environment === 'prod'
      ? { pg: '94.198.216.96', pgDns: '8502f571bae58d9e0c256c7c.twc1.net', redis: '147.45.109.56' }
      : {
          pg: '176.57.214.76',
          pgDns: '24156135dee29739dcebccd4.twc1.net',
          redis: '185.233.187.100',
        };
  if (
    ![expected.pg, expected.pgDns].includes(database.hostname) ||
    valkey.hostname !== expected.redis
  ) {
    throw new Error('Адреса БД не соответствуют окружению');
  }
  // DNS-имена взяты из SAN серверных сертификатов и сверены с IP кластеров.
  // Подключение по IP не проходит проверку имени сертификата.
  database.hostname = expected.pgDns;
  database.searchParams.set('sslmode', 'verify-full');
  database.searchParams.set('sslrootcert', `/run/certs/${prefix.toLowerCase()}_ca_postgres.crt`);
  database.searchParams.delete('uselibpqcompat');
  return {
    DATABASE_URL: database.href,
    VALKEY_URL: valkeyUrl,
    BOT_TOKEN: need(`BOT_TOKEN_${prefix}`),
    TIMEWEB_DNS_TOKEN: need('KORZINA_TIMEWEB_DNS_TOKEN'),
    ...(Object.keys(values).some((key) => key.startsWith(`${prefix}_REGISTRY`))
      ? registryEnv(values, environment)
      : {}),
  };
}

export function dotenvPatch(values) {
  // Одинарные кавычки запрещают интерполяцию $ в Docker Compose. В этих ключах
  // переводов строк быть не должно. Ошибка не содержит значения секрета.
  const lines = Object.entries(values)
    .map(([key, value]) => {
      if (/[\r\n']/.test(value)) throw new Error(`${key}: неподдерживаемый символ для dotenv`);
      return `${key}='${value}'`;
    })
    .join('\n');
  return `${lines}\n`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const values = managedEnv(
      parseEnv(readFileSync(process.argv[3] || '.env', 'utf8')),
      process.argv[2],
    );
    if (process.argv.includes('--dotenv')) process.stdout.write(dotenvPatch(values));
    else
      console.log(
        JSON.stringify(
          {
            environment: process.argv[2],
            keys: Object.keys(values),
            postgresHost: new URL(values.DATABASE_URL).hostname,
            postgresSslMode:
              new URL(values.DATABASE_URL).searchParams.get('sslmode') || 'not configured',
            valkeyHost: new URL(values.VALKEY_URL).hostname,
            valkeyTls: new URL(values.VALKEY_URL).protocol === 'rediss:',
            registry: values.REGISTRY ?? 'not configured',
          },
          null,
          2,
        ),
      );
  } catch {
    console.error(
      'Настройки не подготовлены: проверьте обязательные поля, адреса окружения и формат URL.',
    );
    process.exitCode = 1;
  }
}
