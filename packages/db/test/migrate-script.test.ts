import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { closedPort } from './net.ts';

const run = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/migrate.ts', import.meta.url));

describe('scripts/migrate.ts (pnpm db:migrate)', () => {
  it('БД недоступна: выход 1, настоящая причина, без «упала и откачена» и без пароля', async () => {
    const password = 'unreachable-s3cret';
    const env = {
      PATH: process.env.PATH,
      DATABASE_URL: `postgres://tema:${password}@localhost:${await closedPort()}/tema`,
    };

    const result = await run(process.execPath, [script], { env, timeout: 15_000 }).then(
      () => ({ code: 0, stdout: '', stderr: '' }),
      (error: { code?: number; stdout: string; stderr: string }) => error,
    );

    expect(result.code).toBe(1);
    const output = `${result.stdout}${result.stderr}`;
    expect(output).toContain('Ошибка вне кода миграций');
    expect(output).toMatch(/Причина: .*ECONNREFUSED/);
    expect(output).not.toMatch(/откачена/);
    expect(output).not.toContain(password);
  });
});
