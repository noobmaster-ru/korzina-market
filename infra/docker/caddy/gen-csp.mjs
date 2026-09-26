#!/usr/bin/env node
// Собирает заголовок CSP для app.<domain> из apps/miniapp/dist/csp-hashes.json (PLAN §13.1)
// и печатает сниппет Caddyfile. Запускается при сборке образа caddy (infra/docker/Dockerfile),
// результат импортируется в Caddyfile.prod как /etc/caddy/csp.caddy.
//
// Формат входа (контракт со сборкой miniapp):
//   { "script-src": ["sha256-…"], "style-src": ["sha256-…"] }
// Допускаются и варианты ключей (script / scripts / scriptSrc, style / styles / styleSrc),
// хеш — с кавычками или без: 'sha256-…' | sha256-….
//
// Использование: node gen-csp.mjs <csp-hashes.json>  >  csp.caddy

import { readFileSync } from 'node:fs';

const HASH_RE = /^sha(256|384|512)-[A-Za-z0-9+/]+={0,2}$/;

function fail(message) {
  process.stderr.write(`gen-csp: ${message}\n`);
  process.exit(1);
}

/** Нормализует список хешей: без кавычек, проверка формата, без дублей, стабильный порядок. */
function normalize(list, key) {
  if (!Array.isArray(list)) fail(`«${key}» должен быть массивом строк`);
  const out = new Set();
  for (const item of list) {
    if (typeof item !== 'string') fail(`«${key}»: ожидалась строка, получено ${typeof item}`);
    const hash = item.trim().replace(/^'(.*)'$/, '$1');
    // Строгая проверка ещё и защищает заголовок от инъекции через кавычки и ;
    if (!HASH_RE.test(hash)) fail(`«${key}»: некорректный хеш ${JSON.stringify(item)}`);
    out.add(`'${hash}'`);
  }
  return [...out].sort();
}

const [, , inputPath] = process.argv;
if (!inputPath) fail('укажите путь к csp-hashes.json');

let data;
try {
  data = JSON.parse(readFileSync(inputPath, 'utf8'));
} catch (error) {
  fail(`не удалось прочитать ${inputPath}: ${error instanceof Error ? error.message : error}`);
}
if (data === null || typeof data !== 'object' || Array.isArray(data)) {
  fail('ожидался JSON-объект');
}

const scripts = [];
const styles = [];
for (const [key, value] of Object.entries(data)) {
  if (/^script(s|-?src)?$/i.test(key)) scripts.push(...normalize(value, key));
  else if (/^style(s|-?src)?$/i.test(key)) styles.push(...normalize(value, key));
  else process.stderr.write(`gen-csp: ключ «${key}» пропущен\n`);
}

// Инлайн-скрипт шага 0 (§5.2) без хеша будет заблокирован CSP — предупреждаем в лог сборки.
if (scripts.length === 0) process.stderr.write('gen-csp: нет хешей script-src\n');
if (styles.length === 0) process.stderr.write('gen-csp: нет хешей style-src\n');

const join = (list) => ['', ...new Set(list)].join(' ');

// Директивы — ровно по PLAN §13.1. frame-ancestors разрешает встраивание в Telegram Web;
// X-Frame-Options не ставим вовсе (его снимает Caddyfile.prod).
const policy = [
  "default-src 'self'",
  "img-src 'self' data: blob:",
  `style-src 'self'${join(styles)}`,
  `script-src 'self'${join(scripts)}`,
  "connect-src 'self'",
  'frame-ancestors https://web.telegram.org',
].join('; ');

process.stdout.write(
  `# Сгенерировано infra/docker/caddy/gen-csp.mjs из csp-hashes.json при сборке образа. Не править.\n` +
    `header Content-Security-Policy "${policy}"\n`,
);
