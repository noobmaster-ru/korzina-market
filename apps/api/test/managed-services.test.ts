import { describe, expect, it } from 'vitest';
import {
  assertBotIdentity,
  assertSameDataSources,
  serviceEndpoints,
} from '../src/managed-services.ts';

const pgStage =
  'postgres://role:secret@24156135dee29739dcebccd4.twc1.net/catalog?sslmode=verify-full&sslrootcert=/run/certs/stage.crt';
const pgProd =
  'postgres://role:secret@8502f571bae58d9e0c256c7c.twc1.net/catalog?sslmode=verify-full&sslrootcert=/run/certs/prod.crt';
const redisStage = 'redis://role:secret@185.233.187.100:6379/0';
const redisProd = 'redis://role:secret@147.45.109.56:6379/0';

describe('managed deployment guards', () => {
  it('проверяет бота стенда и отклоняет старый токен или токен другого стенда', () => {
    assertBotIdentity('staging', 'korzina_market_test_bot');
    assertBotIdentity('prod', 'korzina_market_bot');
    for (const [environment, username] of [
      ['prod', 'korzina_market_test_bot'],
      ['staging', 'korzina_market_bot'],
      ['prod', 'temamarketplace_bot'],
      ['dev', 'korzina_market_bot'],
    ]) {
      expect(() => assertBotIdentity(environment ?? '', username ?? '')).toThrow('Токен бота');
    }
  });
  it('принимает отдельные кластеры stage/prod и TLS PostgreSQL', () => {
    expect(serviceEndpoints('staging', pgStage, redisStage).databaseUrl).toBe(pgStage);
    expect(serviceEndpoints('prod', pgProd, redisProd).valkeyUrl).toBe(redisProd);
  });
  it('не позволяет смешать окружения и отключить проверку TLS', () => {
    expect(() => serviceEndpoints('prod', pgStage, redisProd)).toThrow('PostgreSQL');
    expect(() => serviceEndpoints('staging', pgStage, redisProd)).toThrow('Valkey');
    expect(() =>
      serviceEndpoints('staging', pgStage.replace('verify-full', 'disable'), redisStage),
    ).toThrow('verify-full');
    expect(() => serviceEndpoints('dev', pgStage, redisStage)).toThrow('окружение');
  });
  it('разрешает ротацию паролей при тех же источниках данных', () => {
    assertSameDataSources(pgStage, redisStage, [
      [
        `DATABASE_URL=${pgStage.replace('secret', 'rotated')}`,
        `VALKEY_URL=${redisStage.replace('secret', 'rotated')}`,
      ],
    ]);
  });
  it('запрещает смену БД приложения и Redis у любого существующего писателя', () => {
    const current = [`DATABASE_URL=${pgStage}`, `VALKEY_URL=${redisStage}`];
    for (const replacement of [
      pgProd,
      pgStage.replace('/catalog?', '/other?'),
      'postgres://role:secret@postgres:5432/catalog',
    ]) {
      expect(() =>
        assertSameDataSources(pgStage, redisStage, [
          current,
          [`DATABASE_URL=${replacement}`, `VALKEY_URL=${redisStage}`],
        ]),
      ).toThrow('Смена БД');
    }
    expect(() =>
      assertSameDataSources(pgStage, redisStage, [
        [`DATABASE_URL=${pgStage}`, `VALKEY_URL=${redisProd}`],
      ]),
    ).toThrow('Смена БД');
    expect(() => assertSameDataSources(pgStage, redisStage, [[]])).toThrow('Смена БД');
  });
  it('принимает первый запуск без существующих контейнеров', () => {
    assertSameDataSources(pgStage, redisStage, []);
  });
});
