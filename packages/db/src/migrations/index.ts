import type { Migration } from 'kysely/migration';
import * as m20260926120000 from './20260926120000_users_and_identities.ts';
import * as m20260927100000 from './20260927100000_catalog.ts';
import * as m20260927100100 from './20260927100100_settings_and_admin.ts';
import * as m20260927100200 from './20260927100200_tiles_target_root.ts';
import * as m20260927100300 from './20260927100300_pending_image_uploads.ts';
import * as m20260928100000 from './20260928100000_identity_avatars.ts';
import * as m20260928110000 from './20260928110000_image_checks_is_true.ts';
import * as m20260929100000 from './20260929100000_brand_tema.ts';
import * as m20260929110000 from './20260929110000_bot_content.ts';
import * as m20260929120000 from './20260929120000_notifications.ts';
import * as m20260929130000 from './20260929130000_access_state_backfill.ts';
import * as m20260929140000 from './20260929140000_channel_invites.ts';
import * as m20260929150000 from './20260929150000_billing.ts';
import * as m20260929160000 from './20260929160000_billing_consents.ts';
import * as m20260929170000 from './20260929170000_b8_notifications.ts';
import * as m20260929180000 from './20260929180000_stars_reconcile.ts';
import * as m20260929190000 from './20260929190000_legal_documents_v1.ts';
import * as m20260929200000 from './20260929200000_legal_documents_v2.ts';
import * as m20260930100000 from './20260930100000_catalog_import_refs.ts';
import * as m20261001100000 from './20261001100000_supplier_top.ts';
import * as m20261001110000 from './20261001110000_card_only.ts';
import * as m20261003120000 from './20261003120000_brand_korzina.ts';
import * as m20261004120000 from './20261004120000_paid_access_and_autorenew.ts';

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
  '20260927100000_catalog': m20260927100000,
  '20260927100100_settings_and_admin': m20260927100100,
  '20260927100200_tiles_target_root': m20260927100200,
  '20260927100300_pending_image_uploads': m20260927100300,
  '20260928100000_identity_avatars': m20260928100000,
  '20260928110000_image_checks_is_true': m20260928110000,
  '20260929100000_brand_tema': m20260929100000,
  '20260929110000_bot_content': m20260929110000,
  '20260929120000_notifications': m20260929120000,
  '20260929130000_access_state_backfill': m20260929130000,
  '20260929140000_channel_invites': m20260929140000,
  '20260929150000_billing': m20260929150000,
  '20260929160000_billing_consents': m20260929160000,
  '20260929170000_b8_notifications': m20260929170000,
  '20260929180000_stars_reconcile': m20260929180000,
  '20260929190000_legal_documents_v1': m20260929190000,
  '20260929200000_legal_documents_v2': m20260929200000,
  '20260930100000_catalog_import_refs': m20260930100000,
  '20261001100000_supplier_top': m20261001100000,
  '20261001110000_card_only': m20261001110000,
  '20261003120000_brand_korzina': m20261003120000,
  '20261004120000_paid_access_and_autorenew': m20261004120000,
};
