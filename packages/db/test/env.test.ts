import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DATABASE_URL,
  DEFAULT_TEST_DATABASE_URL,
  databaseUrlFromEnv,
  loadEnvFileIfExists,
  testDatabaseUrlFromEnv,
  testEnvFromFile,
} from '../src/env.ts';

describe('env', () => {
  it('без переменных — дефолты dev из infra/compose.yaml', () => {
    expect(databaseUrlFromEnv({})).toBe(DEFAULT_DATABASE_URL);
    expect(testDatabaseUrlFromEnv({})).toBe(DEFAULT_TEST_DATABASE_URL);
  });

  it('переменная важнее дефолта, в production дефолта нет', () => {
    expect(databaseUrlFromEnv({ DATABASE_URL: 'postgres://x/y' })).toBe('postgres://x/y');
    expect(() => databaseUrlFromEnv({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL/);
  });

  describe('loadEnvFileIfExists', () => {
    const keys = ['TEMA_DB_TEST_A', 'TEMA_DB_TEST_B'];
    afterEach(() => {
      for (const key of keys) delete process.env[key];
    });

    it('нет файла — ничего не делает', () => {
      expect(() => loadEnvFileIfExists(join(tmpdir(), 'tema-no-such.env'))).not.toThrow();
    });

    it('читает файл, но не перезаписывает заданные переменные', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'tema-db-env-'));
      try {
        const file = join(dir, '.env');
        await writeFile(file, 'TEMA_DB_TEST_A=from-file\nTEMA_DB_TEST_B=from-file\n');
        process.env.TEMA_DB_TEST_A = 'from-env';
        loadEnvFileIfExists(file);
        expect(process.env.TEMA_DB_TEST_A).toBe('from-env');
        expect(process.env.TEMA_DB_TEST_B).toBe('from-file');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  });

  describe('testEnvFromFile (test.env в vitest.config)', () => {
    async function withEnvFile<T>(content: string, fn: (file: string) => T): Promise<T> {
      const dir = await mkdtemp(join(tmpdir(), 'tema-db-testenv-'));
      try {
        const file = join(dir, '.env');
        await writeFile(file, content);
        return fn(file);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }

    it('берёт из файла только TEST_DATABASE_URL и TEST_VALKEY_URL', async () => {
      const content = [
        'DATABASE_URL=postgres://app/db',
        'NODE_ENV=production',
        'BOT_TOKEN=1:secret',
        'TEST_DATABASE_URL="postgres://t:p@db:5433/tema_test"',
        'TEST_VALKEY_URL=redis://valkey:6380/1',
      ].join('\n');
      const result = await withEnvFile(content, (file) => testEnvFromFile(file, {}));
      expect(result).toEqual({
        TEST_DATABASE_URL: 'postgres://t:p@db:5433/tema_test',
        TEST_VALKEY_URL: 'redis://valkey:6380/1',
      });
    });

    it('окружение процесса важнее файла, пустое значение считается незаданным', async () => {
      const content = 'TEST_DATABASE_URL=postgres://file/x\nTEST_VALKEY_URL=redis://file/1\n';
      const result = await withEnvFile(content, (file) =>
        testEnvFromFile(file, { TEST_DATABASE_URL: 'postgres://env/x', TEST_VALKEY_URL: '' }),
      );
      expect(result).toEqual({ TEST_VALKEY_URL: 'redis://file/1' });
    });

    it('пустые значения в файле пропускает; нет файла — пустой объект', async () => {
      expect(
        await withEnvFile('TEST_DATABASE_URL=\n', (file) => testEnvFromFile(file, {})),
      ).toEqual({});
      expect(testEnvFromFile(join(tmpdir(), 'tema-no-such.env'), {})).toEqual({});
    });
  });
});
