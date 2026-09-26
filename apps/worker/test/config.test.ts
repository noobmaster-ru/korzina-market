import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.ts';

const DATABASE_URL = 'postgres://tema:s3cret@localhost:5432/tema';

describe('loadConfig', () => {
  it('читает DATABASE_URL, LOG_LEVEL и HEALTH_FILE', () => {
    expect(
      loadConfig({ DATABASE_URL, LOG_LEVEL: 'debug', HEALTH_FILE: '/tmp/tema-health' }),
    ).toEqual({
      databaseUrl: DATABASE_URL,
      logLevel: 'debug',
      healthFile: '/tmp/tema-health',
    });
  });

  it('LOG_LEVEL по умолчанию — info, HEALTH_FILE не задан', () => {
    expect(loadConfig({ DATABASE_URL })).toEqual({
      databaseUrl: DATABASE_URL,
      logLevel: 'info',
      healthFile: undefined,
    });
  });

  it('пустые LOG_LEVEL и HEALTH_FILE из .env — это «не задано», как в api и bot', () => {
    expect(loadConfig({ DATABASE_URL, LOG_LEVEL: '', HEALTH_FILE: '' })).toEqual({
      databaseUrl: DATABASE_URL,
      logLevel: 'info',
      healthFile: undefined,
    });
  });

  it('принимает схему postgresql://', () => {
    const url = 'postgresql://tema@db/tema';
    expect(loadConfig({ DATABASE_URL: url }).databaseUrl).toBe(url);
  });

  it('падает без DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('отклоняет не-postgres URL', () => {
    expect(() => loadConfig({ DATABASE_URL: 'http://localhost:5432/tema' })).toThrow(
      /DATABASE_URL/,
    );
  });

  it('отклоняет неизвестный LOG_LEVEL', () => {
    expect(() => loadConfig({ DATABASE_URL, LOG_LEVEL: 'verbose' })).toThrow(/LOG_LEVEL/);
  });

  it('не раскрывает пароль в тексте ошибки', () => {
    const bad = 'postgres://tema:s3cret@localhost:5432/tema';
    expect(() => loadConfig({ DATABASE_URL: bad, LOG_LEVEL: 'nope' })).toThrow(
      expect.objectContaining({ message: expect.not.stringContaining('s3cret') }),
    );
  });
});
