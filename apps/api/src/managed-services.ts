/** PLAN §13.1: защита от смешения окружений и переключения живых писателей на другую БД. */
const clusters = {
  staging: { pg: '24156135dee29739dcebccd4.twc1.net', valkey: '185.233.187.100' },
  prod: { pg: '8502f571bae58d9e0c256c7c.twc1.net', valkey: '147.45.109.56' },
} as const;

/** Проверяем getMe до миграций, чтобы случайно не запустить бота другого стенда. */
export function assertBotIdentity(environment: string, username: string): void {
  const expected = { staging: 'korzina_market_test_bot', prod: 'korzina_market_bot' };
  if (
    (environment !== 'staging' && environment !== 'prod') ||
    username.toLowerCase() !== expected[environment]
  ) {
    throw Object.assign(new Error('Токен бота не соответствует окружению'), {
      code: 'BOT_IDENTITY_MISMATCH',
    });
  }
}

export function serviceEndpoints(environment: string, databaseUrl: string, valkeyUrl: string) {
  if (environment !== 'staging' && environment !== 'prod') throw new Error('Неизвестное окружение');
  const pg = new URL(databaseUrl);
  const valkey = new URL(valkeyUrl);
  if (
    !['postgres:', 'postgresql:'].includes(pg.protocol) ||
    pg.hostname !== clusters[environment].pg
  ) {
    throw new Error('PostgreSQL не соответствует окружению');
  }
  if (pg.searchParams.get('sslmode') !== 'verify-full' || !pg.searchParams.get('sslrootcert')) {
    throw new Error('PostgreSQL требует verify-full и доверенный CA');
  }
  if (
    !['redis:', 'rediss:'].includes(valkey.protocol) ||
    valkey.hostname !== clusters[environment].valkey
  ) {
    throw new Error('Valkey не соответствует окружению');
  }
  return { databaseUrl, valkeyUrl };
}

function dataSource(value: string): string {
  const url = new URL(value);
  return `${url.hostname}:${url.port || (url.protocol.startsWith('postgres') ? '5432' : '6379')}${url.pathname || '/'}`;
}

/** В stdout/log не попадают URL, пароли и окружение контейнеров. */
export function assertSameDataSources(
  databaseUrl: string,
  valkeyUrl: string,
  containers: string[][],
): void {
  for (const entries of containers) {
    for (const [key, target] of [
      ['DATABASE_URL', databaseUrl],
      ['VALKEY_URL', valkeyUrl],
    ] as const) {
      const previous = entries.find((entry) => entry.startsWith(`${key}=`))?.slice(key.length + 1);
      if (!previous || dataSource(previous) !== dataSource(target)) {
        throw new Error(
          'Смена БД у существующих контейнеров запрещена: выполните перенос в окно обслуживания по infra/deploy/MANAGED.md',
        );
      }
    }
  }
}
