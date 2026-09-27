// Создание админа или модератора админки (PLAN §11: email + пароль argon2 + TOTP).
//
//   pnpm --filter @tema/api admin:create -- --email ops@example.ru --role admin
//   pnpm --filter @tema/api admin:create -- --email ops@example.ru --role admin --generate-password
//   pnpm --filter @tema/api admin:create -- --email ops@example.ru --role moderator --reset
//
// Пароль: вводится скрытно (дважды) в терминале, берётся из первой строки stdin, если он не
// терминал (`… | admin:create …`), или генерируется флагом --generate-password (печатается
// один раз). Секрет TOTP генерируется всегда и печатается один раз как otpauth:// URI — его
// нужно сразу добавить в приложение-аутентификатор (QR: `qrencode -t ansiutf8 '<URI>'`).
// --reset: новый пароль и новый TOTP существующему админу (потерян телефон), учётная запись
// включается, открытые сессии завершаются (если задан VALKEY_URL).
//
// Окружение: DATABASE_URL (обязательно), ADMIN_TOTP_KEY (шифрование секрета в БД, как у API;
// в проде и на staging его требует infra/compose.prod.yaml), VALKEY_URL (для --reset),
// APP_DOMAIN (подпись в приложении: admin.<domain>).
//
// На сервере — в работающем контейнере api-1, где это окружение уже есть (вход сборки —
// vite.config.ts, dist/admin-create.js):
//   /opt/tema/<env>/current/deploy/deploy.sh compose exec api-1 node dist/admin-create.js \
//     --email ops@example.ru --role admin
// Только `compose exec`, не `compose run … migrate`: вывод `run` пишется в лог контейнера
// (json-file), откуда Alloy забирает его в Loki (§13.4), а скрипт печатает секрет TOTP и
// сгенерированный пароль. Вывод exec в лог контейнера не попадает (infra/deploy/README.md,
// «Админка»). Пароль и секрет не пишутся ни в журнал приложения, ни в audit_log —
// только в терминал запустившего.
import { parseArgs } from 'node:util';
import { adminRoleSchema } from '@tema/contracts';
import { createDb } from '@tema/db';
import pino from 'pino';
import { z } from 'zod';
import { AdminAccountError, upsertAdminAccount } from '../src/admin/admins.ts';
import { loadAdminConfig } from '../src/admin/config.ts';
import { generatePassword, passwordProblem } from '../src/admin/password.ts';
import { createAdminSessionStore } from '../src/admin/session.ts';
import { createLogger } from '../src/logger.ts';
import { closeValkey, createValkey } from '../src/valkey.ts';

function fail(message: string): never {
  process.stderr.write(`admin:create: ${message}\n`);
  process.exit(1);
}

const USAGE =
  'использование: admin:create --email <email> --role admin|moderator ' +
  '[--generate-password] [--reset] [--issuer <подпись>]';

let values: {
  email?: string;
  role?: string;
  'generate-password'?: boolean;
  reset?: boolean;
  issuer?: string;
  help?: boolean;
};
try {
  ({ values } = parseArgs({
    options: {
      email: { type: 'string' },
      role: { type: 'string' },
      'generate-password': { type: 'boolean' },
      reset: { type: 'boolean' },
      issuer: { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  }));
} catch (error) {
  fail(`${(error as Error).message}\n${USAGE}`);
}
if (values.help) {
  process.stdout.write(`${USAGE}\n`);
  process.exit(0);
}
if (values.email === undefined) fail(`нужен --email\n${USAGE}`);
const role = adminRoleSchema.safeParse(values.role);
if (!role.success) fail(`нужен --role admin или moderator\n${USAGE}`);

const env = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    VALKEY_URL: z.preprocess(
      (value) => (value === '' ? undefined : value),
      z.url({ protocol: /^rediss?$/ }).optional(),
    ),
    APP_DOMAIN: z.string().optional(),
  })
  .safeParse(process.env);
if (!env.success) fail(`некорректное окружение:\n${z.prettifyError(env.error)}`);

let totpKey: Buffer | null;
try {
  totpKey = loadAdminConfig(process.env).totpKey;
} catch (error) {
  fail((error as Error).message);
}
// Вторая линия после compose (`${ADMIN_TOTP_KEY:?}`, infra/compose.prod.yaml): на сервере секрет
// TOTP открытым текстом в БД не пишем — до записи и до ввода пароля.
if (totpKey === null && process.env.NODE_ENV === 'production') {
  fail('ADMIN_TOTP_KEY не задан: на сервере он обязателен (infra/secrets/README.md)');
}

const domain = env.data.APP_DOMAIN;
const issuer =
  values.issuer ??
  (domain !== undefined && domain !== '' && domain !== 'localhost'
    ? `admin.${domain}`
    : 'tema admin');

// ─── Пароль ──────────────────────────────────────────────────────────────────

/** Скрытый ввод в терминале: символы не отображаются, Backspace работает, Ctrl+C — выход. */
function promptHidden(question: string): Promise<string> {
  const { stdin, stderr } = process;
  stderr.write(question);
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  stdin.resume();
  return new Promise((resolve, reject) => {
    let value = '';
    const done = (error: Error | null) => {
      stdin.off('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stderr.write('\n');
      if (error === null) resolve(value);
      else reject(error);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') return done(null);
        if (char === '\u0003' || char === '\u0004') return done(new Error('ввод прерван'));
        if (char === '\u007f' || char === '\b') value = [...value].slice(0, -1).join('');
        else value += char;
      }
    };
    stdin.on('data', onData);
  });
}

/** Первая строка stdin, если он не терминал. */
async function readStdinLine(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return (Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '').trimEnd();
}

async function obtainPassword(): Promise<{ password: string; generated: boolean }> {
  if (values['generate-password']) return { password: generatePassword(), generated: true };
  if (!process.stdin.isTTY) return { password: await readStdinLine(), generated: false };
  for (;;) {
    const first = await promptHidden('Пароль: ');
    const problem = passwordProblem(first);
    if (problem !== null) {
      process.stderr.write(`${problem}, ещё раз\n`);
      continue;
    }
    const second = await promptHidden('Пароль ещё раз: ');
    if (first === second) return { password: first, generated: false };
    process.stderr.write('пароли не совпали, ещё раз\n');
  }
}

let password: { password: string; generated: boolean };
try {
  password = await obtainPassword();
} catch (error) {
  fail((error as Error).message);
}

// ─── Запись ──────────────────────────────────────────────────────────────────

const db = createDb({ connectionString: env.data.DATABASE_URL, applicationName: 'tema-admin-cli' });
let exitCode = 0;
try {
  const account = await upsertAdminAccount(
    db,
    { email: values.email, role: role.data, password: password.password },
    { totpKey, issuer, reset: values.reset === true },
  );

  let sessionsNote = '';
  if (!account.created) {
    if (env.data.VALKEY_URL === undefined) {
      sessionsNote =
        'VALKEY_URL не задан: открытые сессии этого админа не завершены (истекут по ADMIN_SESSION_TTL_S)\n';
    } else {
      const logger = createLogger({
        level: 'error',
        name: 'admin-cli',
        destination: pino.destination(2),
      });
      const valkey = createValkey(env.data.VALKEY_URL, {
        logger,
        connectionName: 'tema-admin-cli',
      });
      try {
        const config = loadAdminConfig(process.env);
        const removed = await createAdminSessionStore({
          valkey,
          idleTtlSeconds: config.sessionIdleTtlSeconds,
          maxAgeSeconds: config.sessionMaxAgeSeconds,
          now: () => new Date(),
        }).destroyAllFor(account.id);
        sessionsNote = `Завершено открытых сессий: ${removed}\n`;
      } finally {
        await closeValkey(valkey);
      }
    }
  }

  process.stdout.write(
    [
      `${account.created ? 'Создан' : 'Сброшен вход'}: ${account.email} (роль ${account.role}, id ${account.id})`,
      ...(password.generated ? [`Пароль (показывается один раз): ${password.password}`] : []),
      'TOTP — добавьте в приложение-аутентификатор сейчас, URI больше не покажется:',
      `  ${account.totpUri}`,
      `  QR в терминале: qrencode -t ansiutf8 '${account.totpUri}'`,
      `  Секрет для ручного ввода: ${account.totpSecret}`,
      ...(totpKey === null
        ? ['ADMIN_TOTP_KEY не задан: секрет TOTP хранится в БД без шифрования']
        : []),
      '',
    ].join('\n') + sessionsNote,
  );
} catch (error) {
  exitCode = 1;
  const message =
    error instanceof AdminAccountError ? error.message : `ошибка: ${(error as Error).message}`;
  process.stderr.write(`admin:create: ${message}\n`);
} finally {
  await db.destroy();
}
process.exit(exitCode);
