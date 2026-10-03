import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dotenvPatch, managedEnv, registryEnv } from './managed-env.mjs';

const stage = {
  STAGE_DATABASE_URL: 'postgres://user:secret@176.57.214.76/catalog',
  STAGE_REDIS_HOST: '185.233.187.100',
  STAGE_REDIS_PORT: '6379',
  STAGE_REDIS_USERNAME: 'user@name',
  STAGE_REDIS_PASSWORD: "a:%@/?## $'",
  BOT_TOKEN_STAGE: 'test-token',
  KORZINA_TIMEWEB_DNS_TOKEN: 'test-dns',
};

test('ACL credentials survive URL encoding; PG uses verified DNS/TLS and container CA path', () => {
  const values = managedEnv(stage, 'staging');
  const redis = new URL(values.VALKEY_URL);
  assert.equal(decodeURIComponent(redis.username), stage.STAGE_REDIS_USERNAME);
  assert.equal(decodeURIComponent(redis.password), stage.STAGE_REDIS_PASSWORD);
  const pg = new URL(values.DATABASE_URL);
  assert.equal(pg.hostname, '24156135dee29739dcebccd4.twc1.net');
  assert.equal(pg.searchParams.get('sslmode'), 'verify-full');
  assert.equal(pg.searchParams.get('sslrootcert'), '/run/certs/stage_ca_postgres.crt');
  assert.ok(dotenvPatch(values).includes("BOT_TOKEN='test-token'"));
});

test('different clusters, incomplete credentials and invalid TLS/port are rejected', () => {
  for (const replacement of [
    { STAGE_DATABASE_URL: 'postgres://user:secret@94.198.216.96/catalog' },
    { STAGE_REDIS_HOST: '147.45.109.56' },
    { STAGE_REDIS_PASSWORD: '' },
    { STAGE_REDIS_TLS: 'maybe' },
    { STAGE_REDIS_PORT: '65536' },
  ])
    assert.throws(() => managedEnv({ ...stage, ...replacement }, 'staging'));
});

test('rediss and a prebuilt URL are supported without decoding secrets into logs', () => {
  assert.equal(
    new URL(managedEnv({ ...stage, STAGE_REDIS_TLS: 'true' }, 'staging').VALKEY_URL).protocol,
    'rediss:',
  );
  const url = 'redis://user:encoded%40password@185.233.187.100:6379/0';
  assert.equal(managedEnv({ ...stage, STAGE_VALKEY_URL: url }, 'staging').VALKEY_URL, url);
});

test('separate PostgreSQL fields override stale URL and preserve password/name with reserved characters', () => {
  const fields = {
    ...stage,
    STAGE_DATABASE_URL: 'postgres://old:old@94.198.216.96/old',
    STAGE_POSTGRESQL_HOST: '176.57.214.76',
    STAGE_POSTGRESQL_PORT: '5432',
    STAGE_POSTGRESQL_USER: 'user@name',
    STAGE_POSTGRESQL_PASSWORD: "pass:##%@'$",
    STAGE_POSTGRESQL_DBNAME: 'catalog/name',
  };
  const value = managedEnv(fields, 'staging');
  const pg = new URL(value.DATABASE_URL);
  assert.equal(decodeURIComponent(pg.username), fields.STAGE_POSTGRESQL_USER);
  assert.equal(decodeURIComponent(pg.password), fields.STAGE_POSTGRESQL_PASSWORD);
  assert.equal(decodeURIComponent(pg.pathname.slice(1)), fields.STAGE_POSTGRESQL_DBNAME);
  assert.doesNotThrow(() => dotenvPatch(value));
  assert.throws(() => managedEnv({ ...fields, STAGE_POSTGRESQL_DBNAME: '' }, 'staging'));
});

test('registry token aliases choose the matching environment and normalize a hostname', () => {
  for (const [environment, prefix, name] of [
    ['staging', 'STAGE', 'stage'],
    ['prod', 'PROD', 'prod'],
  ]) {
    const host = `${name}-korzina-registry.registry.twcstorage.ru`;
    const source = {
      [`${prefix}_REGISTRY`]: host,
      [`${prefix}_REGISTRY_USERNAME`]: 'fixture-user',
      [`${prefix}_REGISTRY_TOKEN`]: 'fixture-token',
      [`${prefix}_REGISTRY_PASSWORD`]: 'obsolete-token',
    };
    const result = registryEnv(source, environment);
    assert.equal(result.REGISTRY, `${host}/korzina`);
    assert.equal(result.REGISTRY_PASSWORD, 'fixture-token');
    assert.equal(
      registryEnv({ ...source, [`${prefix}_REGISTRY`]: `${host}/custom` }, environment).REGISTRY,
      `${host}/custom`,
    );
    assert.throws(() => registryEnv(source, environment === 'prod' ? 'staging' : 'prod'));
    assert.throws(() =>
      registryEnv({ ...source, [`${prefix}_REGISTRY`]: `https://${host}` }, environment),
    );
    assert.throws(() =>
      registryEnv({ ...source, [`${prefix}_REGISTRY`]: 'other.registry.invalid' }, environment),
    );
  }
});
