import type { Kysely } from 'kysely';
import { type MigrationProvider, type MigrationResult, Migrator } from 'kysely/migration';
import { describeDbError } from './errors.ts';
import { migrations } from './migrations/index.ts';

// Миграции без kysely-ctl в проде (§13.3): entry-скрипт приложения вызывает migrateToLatest.
// В dev `pnpm db:migrate` вызывает ту же функцию (scripts/migrate.ts), kysely-ctl нужен только
// для down/list/make/seed. Схема меняется только expand/contract: каждая миграция должна быть
// совместима с кодом, который ещё работает на предыдущей версии (API перезапускается по одному).

/** Статический провайдер: тот же реестр в kysely-ctl, прод-бандле и тестах. */
export const migrationProvider: MigrationProvider = {
  getMigrations: async () => ({ ...migrations }),
};

/**
 * Migrator над реестром. На PostgreSQL Kysely сериализует параллельные запуски сессионным
 * `pg_advisory_lock`, так что два процесса миграций одновременно безопасны.
 */
export function createMigrator<T>(
  db: Kysely<T>,
  provider: MigrationProvider = migrationProvider,
): Migrator {
  return new Migrator({ db, provider });
}

/**
 * Ошибка `migrateToLatest`. Два разных случая — логировать их нужно по-разному:
 * - `failed` задан — упал код этой миграции, её транзакция откачена;
 * - `failed === undefined` — ошибка вне кода миграций: нет соединения с БД, не взята
 *   advisory-блокировка, не читаются служебные таблицы `kysely_migration*`, сбой провайдера
 *   или COMMIT. Писать «миграция упала и откачена» тут нельзя — это уведёт оператора
 *   не туда; настоящая причина — в {@link MigrationError.reason}.
 *
 * В обоих случаях применённые до ошибки миграции ({@link MigrationError.applied}) остаются,
 * а повторный запуск продолжит с первой неприменённой.
 */
export class MigrationError extends Error {
  override readonly name = 'MigrationError';
  /** Результаты этого запуска: применённые (`Success`, уже закоммичены) и упавшая (`Error`). */
  readonly results: readonly MigrationResult[];
  /** Миграция, на которой упали; её изменения откачены. `undefined` — ошибка вне миграций. */
  readonly failed: string | undefined;
  /** Миграции, применённые этим запуском до ошибки. Они остаются в схеме и в `kysely_migration`. */
  readonly applied: readonly string[];
  /**
   * Настоящая причина одной строкой: `cause` с цепочкой и `AggregateError.errors`
   * (например, `connect ECONNREFUSED 127.0.0.1:5432`), без паролей из DATABASE_URL.
   * Сериализатор pino сам `errors` вложенной причины не показывает — логируйте это поле.
   */
  readonly reason: string;

  constructor(cause: unknown, results: readonly MigrationResult[] = []) {
    const failed = results.find((result) => result.status === 'Error')?.migrationName;
    super(
      failed
        ? `Миграция «${failed}» упала, её транзакция откачена`
        : 'Ошибка вне кода миграций (соединение, блокировка или служебные таблицы)',
      { cause },
    );
    this.results = results;
    this.failed = failed;
    this.applied = results
      .filter((result) => result.status === 'Success')
      .map((result) => result.migrationName);
    this.reason = describeDbError(cause);
  }
}

/**
 * Применяет все неприменённые миграции, каждую в своей транзакции, и возвращает выполненные
 * (пустой массив — схема актуальна). При ошибке бросает MigrationError: упавшая миграция
 * откатывается, применённые до неё остаются, следующий запуск продолжит с упавшей. Ошибка вне
 * миграций (соединение, блокировка) — тоже MigrationError, но с `failed === undefined`.
 *
 * Почему не `Migrator.migrateToLatest`: он выполняет всю пачку в ОДНОЙ транзакции (kysely 0.29).
 * Для expand/contract на живой базе (§13.3) это плохо: блокировки первой миграции (например,
 * ACCESS EXCLUSIVE от ALTER TABLE) держатся до конца всей пачки, пока старый код API ждёт.
 * Откат только упавшей миграции безопасен: по правилу expand/contract каждая миграция
 * совместима со старым кодом сама по себе.
 *
 * CREATE INDEX CONCURRENTLY внутри транзакции невозможен. Когда понадобится, такой миграции
 * нужен запуск через `migrateUp({ disableTransactions: true })` — сейчас таких нет.
 *
 * @param provider реестр миграций; другой — только для тестов.
 */
export async function migrateToLatest<T>(
  db: Kysely<T>,
  provider: MigrationProvider = migrationProvider,
): Promise<MigrationResult[]> {
  const migrator = createMigrator(db, provider);
  const applied: MigrationResult[] = [];
  for (;;) {
    // migrateUp: одна следующая миграция в своей транзакции под advisory lock. Состояние
    // перечитывается под блокировкой, поэтому параллельный запуск её не повторит.
    const { error, results = [] } = await migrator.migrateUp();
    if (error !== undefined) {
      throw new MigrationError(error, [...applied, ...results]);
    }
    const succeeded = results.filter((result) => result.status === 'Success');
    if (succeeded.length === 0) {
      return applied;
    }
    applied.push(...succeeded);
  }
}
