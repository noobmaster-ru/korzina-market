import type { Migration } from 'kysely/migration';
import * as m20260926120000 from './20260926120000_users_and_identities.ts';

/**
 * Явный реестр миграций. Прод-бандл Vite не видит папку на диске, поэтому и kysely-ctl,
 * и `migrateToLatest` читают миграции отсюда.
 *
 * Ключ — имя файла без `.ts`: оно записывается в `kysely_migration`, менять его нельзя.
 * Новая миграция: `pnpm --filter @tema/db migrate:make <name>`, затем строка сюда
 * (в шаблоне kysely-ctl `Kysely<any>` — замените на `Kysely<unknown>`, иначе Biome предупредит).
 * Порядок выполнения — по ключам (префикс-время). test/migrations.test.ts сверяет
 * реестр с файлами папки.
 */
export const migrations: Readonly<Record<string, Migration>> = {
  '20260926120000_users_and_identities': m20260926120000,
};
