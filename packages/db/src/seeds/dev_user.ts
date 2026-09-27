import type { Kysely } from 'kysely';
import { DEV_TELEGRAM_USER, seedDevUser } from '../dev-user.ts';
import type { DB } from '../generated/db.ts';

// Dev-сид этапа 0.3. Сиды каталога (плитки, категории, FAQ, тариф, настройки) — catalog.ts.
export async function seed(db: Kysely<DB>): Promise<void> {
  const { userId } = await seedDevUser(db);
  console.info(`dev user: users.id=${userId}, telegram id=${DEV_TELEGRAM_USER.id}`);
}
