import { adminPageWindow } from '@tema/contracts';
import { type RawBuilder, sql } from 'kysely';

// Общие части списков админки (@tema/contracts admin/common.ts): окно страницы Refine
// (`_start`/`_end`), сортировка по одному разрешённому полю, поиск подстрокой.

export { adminPageWindow };

/** Строка → шаблон LIKE «содержит» (`%`, `_` и `\` экранируются) в нижнем регистре. */
export function containsPattern(q: string): string {
  return `%${q.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/** Шаблон LIKE «начинается с». */
export function prefixPattern(q: string): string {
  return `${q.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;
}

/**
 * `ORDER BY <колонка> <направление> NULLS LAST, [<tieBreak>…,] <id> <направление>`. Колонка —
 * из enum контракта (`_sort`), поэтому в SQL как идентификатор, не как значение. `tieBreak` —
 * порядок при равных значениях, как в выдаче Mini App (у поставщиков — имя, §19 п. 36).
 */
export function orderClause(
  column: string,
  order: 'asc' | 'desc',
  idColumn: string,
  tieBreak: readonly string[] = [],
): RawBuilder<unknown> {
  const direction = sql.raw(order === 'desc' ? 'DESC' : 'ASC');
  return sql.join(
    [
      sql`${sql.ref(column)} ${direction} NULLS LAST`,
      ...tieBreak.map((tie) => sql`${sql.ref(tie)} ${direction}`),
      sql`${sql.ref(idColumn)} ${direction}`,
    ],
    sql`, `,
  );
}

export const iso = (date: Date): string => date.toISOString();
export const isoOrNull = (date: Date | null): string | null => date?.toISOString() ?? null;
