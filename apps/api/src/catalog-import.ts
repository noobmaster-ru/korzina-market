// Импорт каталога из книги Excel (PLAN §9 «Задел под импорт»; импорт Садовода, решения
// заказчика 30.09.2026):
//   node dist/catalog-import.js sadovod <каталог> [--dry-run] [--limit N] [--concurrency N] [--file книга.xlsx]
//   node dist/catalog-import.js sadovod --publish
// Готовые images/ (PLAN §9, решение заказчика 02.10.2026):
//   node dist/catalog-import.js prepare <collected.json> --images <s3-manifest.json>
//     --categories <categories.json> --batch-id <id> --output <batch.json>
//   node dist/catalog-import.js batch <batch.json> [--dry-run | --limit N | --publish]
// <каталог> — папка с книгой (единственный .xlsx или --file) и фото по путям из книги
// (supply_photos/…). Сначала --dry-run: отчёт без записи. Запись — поставщики выключены, товары
// черновиками; после выборочной проверки в админке — --publish. На сервере — одноразовый
// контейнер api с папкой только на чтение (infra/deploy/README.md, «Импорт каталога»).
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createDb, describeDbError } from '@tema/db';
import { createS3Client } from '@tema/storage/s3';
import { PgBoss } from 'pg-boss';
import { loadAdminConfig } from './admin/config.ts';
import { planCatalogBatch } from './catalog/import/batch.ts';
import { type ImportResult, loadImportPlan, publishImport } from './catalog/import/load.ts';
import { folderPhotos } from './catalog/import/photos.ts';
import { prepareSadovodBatch } from './catalog/import/prepare-batch.ts';
import {
  type ImportPlan,
  planSadovodImport,
  SADOVOD_SOURCE,
  SKIP_REASONS,
} from './catalog/import/sadovod.ts';
import { readXlsx } from './catalog/import/xlsx.ts';
import { createCatalogWriter, IMAGE_JOB_PRIORITY, pgBossCatalogJobs } from './catalog/writer.ts';
import { loadMigrateConfig } from './config.ts';
import { createLogger } from './logger.ts';

const USAGE = `Использование:
  catalog-import sadovod <каталог> [--dry-run] [--limit N] [--concurrency N] [--file книга.xlsx]
  catalog-import sadovod --publish
  catalog-import batch <партия.json> [--dry-run] [--limit N] [--concurrency N]
  catalog-import batch <партия.json> --publish
  catalog-import prepare <collected.json> --images <s3-manifest.json> --categories <categories.json> --batch-id <id> --output <партия.json>`;

const print = (line = '') => process.stdout.write(`${line}\n`);

function fail(message: string, code = 2): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

function positiveInt(value: string | undefined, name: string): number | undefined {
  if (value === undefined) return undefined;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1) fail(`--${name}: ожидается целое число ≥ 1`);
  return number;
}

async function workbookPath(dir: string, file: string | undefined): Promise<string> {
  if (file !== undefined) return join(dir, file);
  const books = (await readdir(dir)).filter(
    (name) => /\.xlsx$/i.test(name) && !name.startsWith('~$'),
  );
  if (books.length !== 1) fail(`в ${dir} ${books.length} книг .xlsx — укажите --file`);
  return join(dir, books[0] ?? '');
}

function printPlan(plan: ImportPlan): void {
  const products = plan.suppliers.reduce((sum, supplier) => sum + supplier.products.length, 0);
  const photos = plan.suppliers.reduce(
    (sum, supplier) => sum + supplier.products.reduce((n, product) => n + product.photos.length, 0),
    0,
  );
  print(
    `Вход: строк с товарами ${plan.stats.rows}; склеено строк альбомов ${plan.stats.mergedRows}; ` +
      `несколько цен (взята наименьшая) ${plan.stats.multiPrice}; строк с контактами удалено ${plan.stats.contactLinesRemoved}`,
  );
  print(`План: поставщиков ${plan.suppliers.length}, товаров ${products}, фото ${photos}`);
  if (plan.excluded.length > 0) {
    print(`Поставщики не импортируются (${plan.excluded.length}):`);
    for (const supplier of plan.excluded) {
      print(`  - ${supplier.name} — ${supplier.reason} (строк: ${supplier.rows})`);
    }
  }
  const byReason = new Map<string, number>();
  for (const row of plan.skipped) {
    const reason = SKIP_REASONS[row.reason];
    byReason.set(reason, (byReason.get(reason) ?? 0) + 1);
  }
  if (byReason.size > 0) {
    print(`Строки пропущены (${plan.skipped.length}):`);
    for (const [reason, count] of byReason) print(`  - ${reason}: ${count}`);
  }
}

function printResult(result: ImportResult): void {
  const verb = result.dryRun ? 'будут заведены' : 'заведены';
  if (result.categoriesCreated.length > 0) {
    print(`Подкатегории ${verb}: ${result.categoriesCreated.join('; ')}`);
  }
  print(`Поставщики: новых ${result.suppliers.created}, уже были ${result.suppliers.existing}`);
  print(
    `Товары: новых ${result.products.created}, уже были ${result.products.existing}, ` +
      `ошибок ${result.products.failed}, отложено (--limit) ${result.products.deferred}`,
  );
  if (!result.dryRun) {
    print(
      `Фото загружено в S3: ${result.photosUploaded}; готовых фото добавлено в БД: ${result.photosAttached}; аватаров: ${result.avatarsAttached}`,
    );
  }
  if (result.dryRun && (result.photosAttached > 0 || result.avatarsAttached > 0)) {
    print(
      `Готовых фото будет связано с БД: ${result.photosAttached}; аватаров: ${result.avatarsAttached}`,
    );
  }
  if (result.failures.length > 0) {
    print(`Ошибки (${result.failures.length}, первые 30):`);
    for (const failure of result.failures.slice(0, 30)) {
      print(`  - ${failure.externalRef}: ${failure.reason}`);
    }
  }
}

const { values, positionals } = (() => {
  try {
    return parseArgs({
      allowPositionals: true,
      options: {
        'dry-run': { type: 'boolean', default: false },
        publish: { type: 'boolean', default: false },
        limit: { type: 'string' },
        concurrency: { type: 'string' },
        file: { type: 'string' },
        images: { type: 'string' },
        categories: { type: 'string' },
        'batch-id': { type: 'string' },
        output: { type: 'string' },
      },
    });
  } catch (error) {
    return fail(`${(error as Error).message}\n${USAGE}`);
  }
})();

const [source, dirArg] = positionals;
if (source === 'prepare') {
  if (
    !dirArg ||
    !values.images ||
    !values.categories ||
    !values['batch-id'] ||
    !values.output ||
    values.publish ||
    values['dry-run']
  )
    fail(USAGE);
  try {
    const inputs = await Promise.all(
      [dirArg, values.images, values.categories].map(async (path) =>
        JSON.parse(await readFile(resolve(path), 'utf8')),
      ),
    );
    const result = prepareSadovodBatch(inputs[0], inputs[1], inputs[2], values['batch-id']);
    await writeFile(resolve(values.output), `${JSON.stringify(result.batch, null, 2)}\n`, {
      mode: 0o600,
    });
    await writeFile(
      resolve(`${values.output}.report.json`),
      `${JSON.stringify(result.report, null, 2)}\n`,
      { mode: 0o600 },
    );
    print(
      `Подготовлено: поставщиков ${result.report.suppliers}, товаров ${result.report.products}, уникальных изображений ${result.report.images}; исключено поставщиков ${result.report.excludedSuppliers.length}, товаров ${result.report.excludedProducts.length}, контактов ${result.report.excludedContacts.length}`,
    );
    process.exit(0);
  } catch (error) {
    fail((error as Error).message, 1);
  }
}
if (source !== SADOVOD_SOURCE && source !== 'batch') fail(`режим: sadovod или batch\n${USAGE}`);
if ((!values.publish || source === 'batch') && dirArg === undefined) fail(USAGE);
if (values.publish && values['dry-run']) fail('--publish нельзя сочетать с --dry-run');
if (source === 'batch' && values.file !== undefined) fail('batch принимает путь JSON без --file');
const limit = positiveInt(values.limit, 'limit');
const concurrency = positiveInt(values.concurrency, 'concurrency') ?? 4;
const dryRun = values['dry-run'];
let preparedBatch: ReturnType<typeof planCatalogBatch> | undefined;
if (source === 'batch') {
  try {
    preparedBatch = planCatalogBatch(JSON.parse(await readFile(resolve(dirArg ?? ''), 'utf8')));
  } catch (error) {
    fail((error as Error).message);
  }
}

let config: ReturnType<typeof loadMigrateConfig>;
let s3Config: ReturnType<typeof loadAdminConfig>['s3'];
try {
  config = loadMigrateConfig();
  s3Config = loadAdminConfig().s3;
} catch (error) {
  fail((error as Error).message, 1);
}
if (!dryRun && !values.publish && s3Config === null) {
  fail('S3 не настроен (S3_BUCKET, S3_ENDPOINT, S3_REGION и ключи): запись фото невозможна', 1);
}
if (preparedBatch !== undefined && !values.publish) {
  if (s3Config === null) fail('для проверки готовых изображений партии нужен S3', 1);
  if (s3Config.bucket !== preparedBatch.batch.bucket)
    fail('бакет партии отличается от S3_BUCKET окружения', 1);
}

const logger = createLogger({ level: config.logLevel, name: 'catalog-import' });
const db = createDb({
  connectionString: config.databaseUrl,
  maxConnections: concurrency + 2,
  applicationName: 'tema-catalog-import',
});
// pg-boss только как продюсер `images.process` (как в main.ts); очереди создаёт worker.
const boss = new PgBoss({
  connectionString: config.databaseUrl,
  schema: 'pgboss',
  application_name: 'tema-catalog-import',
  supervise: false,
  schedule: false,
});
boss.on('error', (err) => logger.error({ err }, 'pg-boss: ошибка'));
// Фото импорта обрабатываются после фото модераторов.
const writer = createCatalogWriter({
  db,
  jobs: pgBossCatalogJobs(boss, { priority: IMAGE_JOB_PRIORITY.import }),
});

try {
  if (!dryRun) await boss.start();
  if (values.publish) {
    const result = await publishImport(
      { db, writer, logger },
      preparedBatch?.plan.source ?? SADOVOD_SOURCE,
      preparedBatch?.plan.suppliers.flatMap((s) => s.products.map((p) => p.externalRef)),
    );
    print(
      `Опубликовано товаров: ${result.published}; черновиков без готового фото: ${result.withoutReadyPhoto}; ` +
        `включено поставщиков: ${result.suppliersActivated}`,
    );
  } else {
    const dir =
      preparedBatch === undefined ? resolve(dirArg ?? '.') : dirname(resolve(dirArg ?? ''));
    const book =
      preparedBatch === undefined ? await workbookPath(dir, values.file) : resolve(dirArg ?? '');
    print(
      `Импорт «${preparedBatch?.plan.source ?? SADOVOD_SOURCE}» из ${book} — ${dryRun ? 'сухой прогон, без записи' : 'запись'}`,
    );
    const plan = preparedBatch?.plan ?? planSadovodImport(readXlsx(await readFile(book)));
    printPlan(plan);
    const result = await loadImportPlan(
      {
        db,
        writer,
        s3: s3Config === null ? null : createS3Client(s3Config),
        photos: folderPhotos(dir),
        logger,
        ...(preparedBatch === undefined ? {} : { readyImages: preparedBatch.readyImages }),
      },
      plan,
      { dryRun, concurrency, ...(limit === undefined ? {} : { limit }) },
    );
    printResult(result);
    if (result.products.failed > 0) process.exitCode = 1;
  }
} catch (error) {
  logger.error({ err: error, reason: describeDbError(error) }, 'catalog-import: ошибка');
  process.exitCode = 1;
} finally {
  if (!dryRun) await boss.stop({ graceful: true });
  await db.destroy();
}
