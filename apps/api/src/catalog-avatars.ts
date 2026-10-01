// Подготовка на машине с доступом к t.me, запись — на сервере через штатный CatalogWriter.
// node dist/catalog-avatars.js prepare <книга.xlsx> <каталог>
// node dist/catalog-avatars.js apply <каталог> [--apply] (по умолчанию сухой прогон)
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createDb } from '@tema/db';
import { createS3Client } from '@tema/storage/s3';
import { PgBoss } from 'pg-boss';
import { loadAdminConfig } from './admin/config.ts';
import { UPLOAD_MAX_BYTES, uuidv7 } from './admin/uploads.ts';
import {
  avatarDigest,
  avatarExtension,
  avatarManifestSchema,
  prepareTelegramAvatars,
} from './catalog/import/telegram-avatars.ts';
import { createCatalogWriter, pgBossCatalogJobs } from './catalog/writer.ts';
import { loadMigrateConfig } from './config.ts';

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: { apply: { type: 'boolean', default: false } },
});
const [command, path, destination] = positionals;
if (
  path === undefined ||
  (command !== 'prepare' && command !== 'apply') ||
  (command === 'prepare' && destination === undefined)
) {
  throw new Error('catalog-avatars prepare <книга.xlsx> <каталог> | apply <каталог> [--apply]');
}
if (command === 'prepare') {
  const manifest = await prepareTelegramAvatars(resolve(path), resolve(destination ?? ''));
  console.log(
    `Аватары: найдено ${manifest.entries.length}, нет фото или недоступно ${manifest.missing.length}`,
  );
  for (const row of manifest.missing) console.log(`Нет фото: ${row.name} (${row.externalRef})`);
} else {
  const dir = resolve(path);
  const manifest = avatarManifestSchema.parse(
    JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')),
  );
  if (new Set(manifest.entries.map((row) => row.externalRef)).size !== manifest.entries.length)
    throw new Error('Повтор поставщика в манифесте');
  // Проверяем все файлы до начала записи: безопасные имена, размер, формат и контрольная сумма.
  const files = new Map<string, Uint8Array>();
  for (const entry of manifest.entries) {
    const bytes = await readFile(join(dir, entry.file));
    if (
      bytes.length > UPLOAD_MAX_BYTES ||
      avatarExtension(bytes) !== entry.file.split('.').at(-1) ||
      avatarDigest(bytes) !== entry.sha256
    )
      throw new Error(`Неверный файл: ${entry.file}`);
    files.set(entry.externalRef, bytes);
  }
  const config = loadMigrateConfig();
  const s3Config = loadAdminConfig().s3;
  if (values.apply && s3Config === null) throw new Error('S3 не настроен');
  const db = createDb({
    connectionString: config.databaseUrl,
    applicationName: 'tema-catalog-avatars',
    maxConnections: 2,
  });
  const boss = new PgBoss({
    connectionString: config.databaseUrl,
    schema: 'pgboss',
    supervise: false,
    schedule: false,
  });
  boss.on('error', () => {
    console.error('Ошибка очереди аватаров');
    process.exitCode = 1;
  });
  const writer = createCatalogWriter({ db, jobs: pgBossCatalogJobs(boss) });
  const s3 = s3Config === null ? null : createS3Client(s3Config);
  let uploaded = 0;
  let skipped = 0;
  try {
    const suppliers = await db
      .selectFrom('suppliers')
      .select(['id', 'external_ref', 'avatar_key', 'avatar_upload_key'])
      .where('external_ref', 'like', 'sadovod:%')
      .execute();
    const byRef = new Map(suppliers.map((row) => [row.external_ref, row]));
    if (values.apply) await boss.start();
    for (const entry of manifest.entries) {
      const supplier = byRef.get(entry.externalRef);
      // Существующие фото и правки модератора сохраняются; повторный запуск безопасен.
      if (!supplier || supplier.avatar_key !== null || supplier.avatar_upload_key !== null) {
        skipped++;
        continue;
      }
      if (values.apply && s3 !== null) {
        const key = `uploads/${uuidv7(new Date())}.${entry.file.split('.').at(-1)}`;
        const bytes = files.get(entry.externalRef);
        if (bytes === undefined) throw new Error('Нет подготовленного файла');
        await s3.putObject(key, bytes, {
          contentType: entry.file.endsWith('.jpg')
            ? 'image/jpeg'
            : entry.file.endsWith('.png')
              ? 'image/png'
              : 'image/webp',
        });
        try {
          await writer.setSupplierAvatar({ adminId: null }, supplier.id, key);
        } catch (error) {
          await s3.deleteObject(key);
          throw error;
        }
      }
      uploaded++;
    }
    console.log(
      `${values.apply ? 'Поставлено на обработку' : 'Будет загружено'}: ${uploaded}; пропущено (нет поставщика или уже есть фото): ${skipped}`,
    );
  } finally {
    if (values.apply) await boss.stop({ graceful: true });
    await db.destroy();
  }
}
