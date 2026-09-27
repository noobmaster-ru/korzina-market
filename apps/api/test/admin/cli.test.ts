import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAdminSessionStore } from '../../src/admin/session.ts';
import { totpCode } from '../../src/admin/totp.ts';
import { type AdminTestContext, createAdminTestContext } from './helpers.ts';

// CLI создания админа (PLAN §11): scripts/admin-create.ts. Пароль — из stdin (не терминал) или
// сгенерированный; секрет TOTP печатается один раз как otpauth:// URI; в БД — argon2-хеш и
// секрет, зашифрованный ADMIN_TOTP_KEY. Созданный админ входит через API.

const SCRIPT = fileURLToPath(new URL('../../scripts/admin-create.ts', import.meta.url));
const TOTP_KEY = 'a1'.repeat(32);
const PASSWORD = 'very long test password 42';

let t: AdminTestContext;

beforeAll(async () => {
  t = await createAdminTestContext({ env: { ADMIN_TOTP_KEY: TOTP_KEY } });
});

afterAll(async () => {
  await t?.close();
});

interface RunResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

function runCli(
  args: readonly string[],
  stdin: string,
  env: Record<string, string> = {},
): Promise<RunResult> {
  const {
    DATABASE_URL: _db,
    VALKEY_URL: _valkey,
    ADMIN_TOTP_KEY: _key,
    APP_DOMAIN: _domain,
    ...base
  } = process.env;
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      env: {
        ...base,
        DATABASE_URL: t.testDb.connectionString,
        ADMIN_TOTP_KEY: TOTP_KEY,
        APP_DOMAIN: 'example.ru',
        ...env,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

function secretFrom(stdout: string): string {
  const uri = /otpauth:\/\/totp\/\S+/.exec(stdout)?.[0] ?? '';
  return new URL(uri).searchParams.get('secret') ?? '';
}

async function login(email: string, password: string, secret: string) {
  t.clock.advance();
  return t.request('POST', '/api/admin/v1/auth/login', {
    body: { email, password, totp: totpCode(secret, t.clock.now) },
  });
}

describe('scripts/admin-create.ts', () => {
  it('пароль из stdin: админ создан, URI с подписью admin.<domain>, секрет в БД зашифрован', async () => {
    const result = await runCli(['--email', 'Ops@Example.ru', '--role', 'admin'], `${PASSWORD}\n`);
    expect(result.code, result.stderr).toBe(0);
    expect(result.stdout).toContain('Создан: ops@example.ru (роль admin');
    expect(result.stdout).toMatch(/otpauth:\/\/totp\/admin\.example\.ru:ops%40example\.ru\?/);
    expect(result.stdout).not.toContain(PASSWORD);

    const row = await t.db
      .selectFrom('admin_users')
      .selectAll()
      .where('email', '=', 'ops@example.ru')
      .executeTakeFirstOrThrow();
    expect(row.role).toBe('admin');
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(row.totp_secret).toMatch(/^enc:v1:/);
    expect(row.totp_secret).not.toContain(secretFrom(result.stdout));

    const response = await login('ops@example.ru', PASSWORD, secretFrom(result.stdout));
    expect(response.statusCode, response.body).toBe(200);
  });

  it('--generate-password печатает пароль один раз, с ним можно войти', async () => {
    const result = await runCli(
      ['--email', 'mod@example.ru', '--role', 'moderator', '--generate-password'],
      '',
    );
    expect(result.code, result.stderr).toBe(0);
    const password = /Пароль \(показывается один раз\): (\S+)/.exec(result.stdout)?.[1] ?? '';
    expect(password).toHaveLength(24);
    const response = await login('mod@example.ru', password, secretFrom(result.stdout));
    expect(response.statusCode).toBe(200);
  });

  it('повторный email — ошибка; --reset выдаёт новый TOTP, старый перестаёт работать', async () => {
    const first = await runCli(['--email', 'reset@example.ru', '--role', 'moderator'], PASSWORD);
    expect(first.code, first.stderr).toBe(0);
    const oldSecret = secretFrom(first.stdout);

    const duplicate = await runCli(
      ['--email', 'reset@example.ru', '--role', 'moderator'],
      PASSWORD,
    );
    expect(duplicate.code).toBe(1);
    expect(duplicate.stderr).toContain('уже есть');

    const newPassword = 'another long password 77';
    const reset = await runCli(
      ['--email', 'reset@example.ru', '--role', 'admin', '--reset'],
      newPassword,
    );
    expect(reset.code, reset.stderr).toBe(0);
    expect(reset.stdout).toContain('Сброшен вход: reset@example.ru (роль admin');
    expect(reset.stdout).toContain('VALKEY_URL не задан');
    const newSecret = secretFrom(reset.stdout);
    expect(newSecret).not.toBe(oldSecret);

    expect((await login('reset@example.ru', PASSWORD, newSecret)).statusCode).toBe(401);
    expect((await login('reset@example.ru', newPassword, oldSecret)).statusCode).toBe(401);
    const ok = await login('reset@example.ru', newPassword, newSecret);
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ admin: { role: 'admin' } });

    const missing = await runCli(
      ['--email', 'ghost@example.ru', '--role', 'admin', '--reset'],
      PASSWORD,
    );
    expect(missing.code).toBe(1);
  });

  it('неверные аргументы и короткий пароль — код 1, ничего не создано', async () => {
    expect((await runCli(['--email', 'x@example.ru'], PASSWORD)).code).toBe(1);
    expect((await runCli(['--email', 'x@example.ru', '--role', 'root'], PASSWORD)).code).toBe(1);
    const short = await runCli(['--email', 'short@example.ru', '--role', 'admin'], 'short');
    expect(short.code).toBe(1);
    expect(short.stderr).toContain('пароль короче');
    const rows = await t.db
      .selectFrom('admin_users')
      .select('email')
      .where('email', 'in', ['x@example.ru', 'short@example.ru'])
      .execute();
    expect(rows).toEqual([]);
  });

  it('без DATABASE_URL — код 1 без значений окружения в тексте', async () => {
    const result = await runCli(['--email', 'a@example.ru', '--role', 'admin'], PASSWORD, {
      DATABASE_URL: 'not a url',
    });
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('DATABASE_URL');
    expect(result.stderr).not.toContain(TOTP_KEY);
  });
});

describe('завершение сессий админа (сброс входа)', () => {
  it('destroyAllFor удаляет только сессии этого админа (с учётом префикса ключей)', async () => {
    const a = await t.createAdmin('moderator');
    const b = await t.createAdmin('moderator');
    const store = createAdminSessionStore({
      valkey: t.valkey.client,
      idleTtlSeconds: 600,
      maxAgeSeconds: 3600,
      now: () => t.clock.now,
    });
    const a1 = await store.create(a.id);
    const a2 = await store.create(a.id);
    const b1 = await store.create(b.id);
    expect(await store.destroyAllFor(a.id)).toBe(2);
    expect(await store.touch(a1.token)).toBeNull();
    expect(await store.touch(a2.token)).toBeNull();
    expect(await store.touch(b1.token)).toMatchObject({ adminId: b.id });
  });
});
