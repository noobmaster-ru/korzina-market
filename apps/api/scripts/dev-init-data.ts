// Dev-мок Mini App вне Telegram: подписывает initData для DEV_TELEGRAM_USER токеном тестового
// бота и пишет VITE_DEV_INIT_DATA в apps/miniapp/.env.local (файл в .gitignore).
//
//   pnpm --filter @tema/api dev:init-data [--out <путь к .env-файлу>]
//
// BOT_TOKEN — из окружения или корневого .env (тот же, что у API). initData действует
// INIT_DATA_MAX_AGE_S (по умолчанию 24 ч) — потом запустить скрипт ещё раз.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { DEV_TELEGRAM_USER } from '@tema/db';
import { createTelegramAuth, signInitData } from '@tema/telegram';

const ENV_KEY = 'VITE_DEV_INIT_DATA';
const DEFAULT_OUT = fileURLToPath(new URL('../../miniapp/.env.local', import.meta.url));

function fail(message: string): never {
  process.stderr.write(`dev-init-data: ${message}\n`);
  process.exit(1);
}

if (process.env.NODE_ENV === 'production') {
  fail('только для разработки: в production не запускается');
}

const { values } = parseArgs({ options: { out: { type: 'string' } } });
const outPath = resolve(values.out ?? DEFAULT_OUT);

const botToken = process.env.BOT_TOKEN;
if (!botToken) {
  fail('BOT_TOKEN не задан: токен тестового бота — в корневом .env (см. .env.example)');
}

// `signature` (Ed25519 для третьих сторон) сервер не проверяет, но парсер initData в
// @tma.js/sdk требует поле — ставим заглушку того же формата (64 байта в base64url).
const authDate = new Date();
const initData = signInitData(
  { user: DEV_TELEGRAM_USER, signature: randomBytes(64).toString('base64url') },
  botToken,
  authDate,
);

// Самопроверка тем же кодом, что и в API (§6.1): строка гарантированно пройдёт bootstrap.
const verified = await createTelegramAuth({ botToken }).verify(initData);
if (!verified.ok) {
  fail(`подписанная initData не прошла проверку: ${verified.reason}`);
}

// URLSearchParams кодирует всё, кроме [A-Za-z0-9*-._], `%XX`, `+`, `&` и `=`: значение
// без кавычек безопасно для dotenv и не содержит `$` для dotenv-expand в Vite.
if (!/^[\w%&=*+.-]+$/.test(initData)) {
  fail('неожиданные символы в initData — не записываю');
}

let existing = '';
try {
  existing = readFileSync(outPath, 'utf8');
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}
// Остальные переменные файла сохраняем, прежнее значение ключа заменяем.
const kept = existing.split('\n').filter((line) => !line.startsWith(`${ENV_KEY}=`));
while (kept.length > 0 && kept.at(-1) === '') kept.pop();
writeFileSync(outPath, `${[...kept, `${ENV_KEY}=${initData}`].join('\n')}\n`);

const maxAgeSeconds = Number(process.env.INIT_DATA_MAX_AGE_S) || 86_400;
const validUntil = new Date(authDate.getTime() + maxAgeSeconds * 1000);
process.stdout.write(
  `${ENV_KEY} записан в ${relative(process.cwd(), outPath)} ` +
    `(user ${DEV_TELEGRAM_USER.id}, действует до ${validUntil.toISOString()})\n`,
);
