// Проверка ключа приложения в бакете фото (PLAN §13.1; infra/secrets/README.md): тем же клиентом
// S3, что у worker, — запись, метаданные и удаление пробного объекта в avatars/. Удалять фото
// нужно задаче avatars.cleanup (§5.4, §10): прежние фото профиля пользователей.
//
// Запуск из корня репозитория. Ключ — из sops-файла окружения, на экран и в историю shell он
// не попадает:
//   SOPS_AGE_KEY_FILE=<ключ age> sops exec-env infra/secrets/staging.env 'node scripts/s3-check.ts staging'
// Endpoint, регион и бакет — из infra/deploy/<env>.env; переменные окружения важнее файла.
// Код выхода: 0 — все шаги прошли, 1 — нет, 2 — неверный запуск.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { createS3Client, S3Error } from '../packages/storage/src/s3.ts';

const target = process.argv[2];
if (target !== 'staging' && target !== 'prod') {
  console.error('использование: node scripts/s3-check.ts <staging|prod>');
  process.exit(2);
}

const deployEnv = parseEnv(
  readFileSync(new URL(`../infra/deploy/${target}.env`, import.meta.url), 'utf8'),
);
function setting(name: string): string {
  const value = process.env[name] || deployEnv[name];
  if (!value) {
    console.error(`не задан ${name}: ключ — из infra/secrets/${target}.env (sops exec-env)`);
    process.exit(2);
  }
  return value;
}

const s3 = createS3Client({
  endpoint: setting('S3_ENDPOINT'),
  region: setting('S3_REGION'),
  bucket: setting('S3_BUCKET'),
  accessKeyId: setting('S3_ACCESS_KEY_ID'),
  secretAccessKey: setting('S3_SECRET_ACCESS_KEY'),
  forcePathStyle: (process.env.S3_FORCE_PATH_STYLE || deployEnv.S3_FORCE_PATH_STYLE) === 'true',
});
const key = `avatars/s3-check-${randomUUID()}.txt`;
let failed = false;

/** Шаг проверки: «ok» с итогом или «FAIL» со статусом и кодом S3 (без секретов). */
async function step(name: string, run: () => Promise<string>): Promise<boolean> {
  try {
    console.log(`ok    ${name}: ${await run()}`);
    return true;
  } catch (error) {
    failed = true;
    const reason = error instanceof S3Error ? `${error.status} ${error.code}` : String(error);
    console.log(`FAIL  ${name}: ${reason}`);
    return false;
  }
}

console.log(`бакет ${s3.bucket}, пробный объект ${key}`);
const written = await step('запись', async () => {
  await s3.putObject(key, `tema s3-check ${new Date().toISOString()}\n`, {
    contentType: 'text/plain',
  });
  return 'объект создан';
});
if (written) {
  await step('метаданные', async () => {
    const info = await s3.headObject(key);
    if (info === null) throw new Error('объекта нет сразу после записи');
    return `${info.contentLength} байт`;
  });
  const deleted = await step('удаление', async () => {
    await s3.deleteObject(key);
    return 'запрос принят';
  });
  if (deleted) {
    await step('объекта больше нет', async () => {
      if ((await s3.headObject(key)) !== null) throw new Error('объект на месте');
      return 'HEAD → 404';
    });
  } else {
    console.log(`      пробный объект остался — удалите его в панели S3: ${key}`);
  }
}
process.exitCode = failed ? 1 : 0;
