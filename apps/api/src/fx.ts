import type { FxDto } from '@tema/contracts';
import type { Database } from '@tema/db';
import { kztPerRubWithMarkup } from '@tema/domain';
import { sql } from 'kysely';

/**
 * Курс для «1 ₽ = 5,94 ₸» [9296] (§8.5): последний известный курс RUB→KZT (при сбое `fx.fetch`
 * остаётся предыдущий) с наценкой `app_settings.kzt_markup_percent`. `null` — курс ещё ни разу
 * не получен. Берём самый свежий по `fetched_at`, а не по `date`: ЦБ РФ даёт дату установления
 * курса (в выходные — субботнюю), Нацбанк РК — дату запроса. Иначе строка фолбэка оставалась бы
 * главной и после восстановления ЦБ; fx.fetch раз в час перезаписывает строку ЦБ, и она снова
 * становится свежей. При равном времени важнее ЦБ, затем более поздняя дата.
 */
export async function loadFx(db: Database): Promise<FxDto | null> {
  const row = await db
    .selectFrom('fx_rates')
    .innerJoin('app_settings', (join) => join.onTrue())
    .select(['fx_rates.rate', 'fx_rates.date', 'app_settings.kzt_markup_percent'])
    .where('fx_rates.base', '=', 'RUB')
    .where('fx_rates.quote', '=', 'KZT')
    .orderBy('fx_rates.fetched_at', 'desc')
    .orderBy(sql`fx_rates.source = 'cbr'`, 'desc')
    .orderBy('fx_rates.date', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (row === undefined) return null;
  return {
    // numeric читается строкой (@tema/db, client.ts).
    kzt_per_rub: kztPerRubWithMarkup(Number(row.rate), Number(row.kzt_markup_percent)),
    date: row.date,
  };
}
