import { type Kysely, sql } from 'kysely';

// Состояние доступа для уже выданных триалов (PLAN §8.1; этап 4.3). До этапа 4 триал на staging
// выдавали SQL-запросом без `access_state`: API считает доступ по `trial_ends_at` и так, а
// access.recompute (apps/worker) находит окончание доступа по `access_state` — без этой правки
// такие пользователи не получили бы B4. Закончившийся триал оставляем `inactive`: переход уже
// случился, B4 за него не нужен.
//
// Миграция «заморожена во времени»: Kysely<unknown>.

export async function up(db: Kysely<unknown>): Promise<void> {
  await sql`
    UPDATE users SET access_state = 'trial', access_state_changed_at = now()
    WHERE access_state = 'inactive' AND trial_ends_at > now()
  `.execute(db);
}

export async function down(): Promise<void> {
  // Состояние — кэш по данным триала; возвращать `inactive` незачем.
}
