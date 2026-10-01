import { similarFeatures, similarQuery, similarScore } from '@tema/domain';
import { sql } from 'kysely';
import type { Database } from './client.ts';
import { productIsVisible } from './visibility.ts';
export interface RankedProduct {
  id: string;
  score: number;
}
export async function rankSimilar(db: Database, text: string): Promise<RankedProduct[]> {
  const features = similarFeatures(text),
    query = similarQuery(features);
  if (!query) return [];
  const priority = [...new Set([query, ...features.terms.map((w) => `${w}:*`)])].join(' | ');
  // GIN-кандидаты ограничены 500; поставщики никогда не входят в поиск по ссылке.
  let rows = await db
    .selectFrom('products as p')
    .innerJoin('categories as c', 'c.id', 'p.category_id')
    .innerJoin('categories as r', 'r.id', 'c.parent_id')
    .select([
      'p.id',
      'p.title',
      'p.description',
      sql<string>`c.title || ' ' || r.title`.as('category'),
    ])
    .where(productIsVisible('p'))
    .where(sql<boolean>`p.search_tsv @@ to_tsquery('ru',${query})`)
    .orderBy(sql`ts_rank(p.search_tsv,to_tsquery('ru',${priority}))`, 'desc')
    .orderBy('p.id', 'desc')
    .limit(500)
    .execute();
  if (rows.length === 0) {
    const term = features.terms.slice(0, 6).join(' ');
    rows = await db.transaction().execute(async (trx) => {
      // Те же GIN/порог, что текстовый поиск; SET LOCAL не меняет соседние запросы.
      await sql`SELECT set_config('pg_trgm.word_similarity_threshold','0.4',true),
        set_config('enable_seqscan','off',true), set_config('max_parallel_workers_per_gather','0',true)`.execute(
        trx,
      );
      return trx
        .selectFrom('products as p')
        .innerJoin('categories as c', 'c.id', 'p.category_id')
        .innerJoin('categories as r', 'r.id', 'c.parent_id')
        .select([
          'p.id',
          'p.title',
          'p.description',
          sql<string>`c.title || ' ' || r.title`.as('category'),
        ])
        .where(productIsVisible('p'))
        .where(sql<boolean>`${term} <% lower(p.title)`)
        .orderBy('p.id', 'desc')
        .limit(500)
        .execute();
    });
  }
  return rows
    .map((row) => ({
      id: row.id,
      score: similarScore(features, row.title, row.description ?? '', row.category),
    }))
    .filter((row) => row.score >= 6)
    .sort((a, b) => b.score - a.score || b.id.localeCompare(a.id));
}
