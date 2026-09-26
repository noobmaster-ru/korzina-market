import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../src/migrate.ts', import.meta.url));

/** Порт на 127.0.0.1, на котором никто не слушает. */
async function closedPort(): Promise<number> {
  const server = createServer().listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as { port: number };
  server.close();
  await once(server, 'close');
  return port;
}

describe('src/migrate.ts (прод-entry миграций, §13.3)', () => {
  it('БД недоступна: выход 1, отдельное сообщение с настоящей причиной, без пароля', async () => {
    const password = 'unreachable-s3cret';
    const env = {
      PATH: process.env.PATH,
      LOG_LEVEL: 'info',
      // localhost: pg пробует ::1 и 127.0.0.1 и бросает AggregateError с пустым message.
      DATABASE_URL: `postgres://tema:${password}@localhost:${await closedPort()}/tema`,
    };

    const result = await run(process.execPath, [SCRIPT], { env, timeout: 15_000 }).then(
      () => ({ code: 0, stdout: '', stderr: '' }),
      (error: { code?: number; stdout: string; stderr: string }) => error,
    );

    expect(result.code).toBe(1);
    const records = result.stdout
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    const failure = records.find((record) => record.level === 50);
    expect(failure?.msg).toMatch(/^migrate: ошибка вне кода миграций/);
    expect(failure?.err).toMatchObject({ reason: expect.stringMatching(/ECONNREFUSED/) });
    expect(failure).not.toHaveProperty('failed');
    expect(result.stdout).not.toMatch(/откачена/);
    expect(`${result.stdout}${result.stderr}`).not.toContain(password);
  });
});
