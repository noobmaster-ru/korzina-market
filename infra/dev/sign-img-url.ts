// Подписывает URL imgproxy для dev и отладки (PLAN §5.4, §13.1). Только node:crypto, без зависимостей.
// Запуск из корня:
//   node --env-file=infra/imgproxy/dev.env infra/dev/sign-img-url.ts <пресеты> <ключ> [формат] [--plain] [--origin=URL]
//   node --env-file=infra/imgproxy/dev.env infra/dev/sign-img-url.ts card:x3 test/product.png avif
// <пресеты> — имена из infra/imgproxy/presets.conf через «:» (card, card:x2, supplier-hero:x3 …).
// <ключ> — путь оригинала в источнике: в dev — внутри infra/dev/images, в проде — ключ в бакете.
// Переменные: IMGPROXY_KEY, IMGPROXY_SALT (hex), IMG_SOURCE_PREFIX (local:/// или s3://<bucket>/).
// Для staging/прода ключи передаются через окружение (sops), оно важнее значений из --env-file.
import { createHmac } from 'node:crypto';
import { parseArgs } from 'node:util';

const PATH_PREFIX = '/img'; // = IMGPROXY_PATH_PREFIX (infra/imgproxy/imgproxy.env)

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    plain: { type: 'boolean', default: false },
    origin: { type: 'string', default: 'https://app.localhost:8443' },
  },
});

const [presets, key, format = 'webp'] = positionals;
const { IMGPROXY_KEY, IMGPROXY_SALT, IMG_SOURCE_PREFIX } = process.env;

if (!presets || !key || !IMGPROXY_KEY || !IMGPROXY_SALT || !IMG_SOURCE_PREFIX) {
  console.error(
    'Использование: node --env-file=infra/imgproxy/dev.env infra/dev/sign-img-url.ts ' +
      '<пресеты> <ключ> [avif|webp|jpg|png] [--plain] [--origin=URL]\n' +
      'Нужны переменные IMGPROXY_KEY, IMGPROXY_SALT, IMG_SOURCE_PREFIX.',
  );
  process.exit(1);
}

const source = IMG_SOURCE_PREFIX + key.replace(/^\/+/, '');

// По умолчанию источник в base64url: не нужно экранирование и нет «//» в пути.
// --plain удобнее читать в логах; спецсимволы экранируем, «:» и «/» оставляем.
const sourcePart = values.plain
  ? `plain/${source
      .split('/')
      .map((segment) => encodeURIComponent(segment).replaceAll('%3A', ':'))
      .join('/')}@${format}`
  : `${Buffer.from(source).toString('base64url')}.${format}`;

const path = `/${presets}/${sourcePart}`;

// Подпись imgproxy: base64url(HMAC-SHA256(key, salt ‖ path)), путь — без PATH_PREFIX.
const signature = createHmac('sha256', Buffer.from(IMGPROXY_KEY, 'hex'))
  .update(Buffer.from(IMGPROXY_SALT, 'hex'))
  .update(path)
  .digest('base64url');

const urlPath = `${PATH_PREFIX}/${signature}${path}`;
console.log(urlPath);
console.log(values.origin + urlPath);
