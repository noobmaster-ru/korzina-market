import type { CategoryResponse, FaqResponse } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { ImgproxySigner } from '@tema/storage';
import { sql } from 'kysely';
import type { ProductFilter } from './products.ts';

// Категории [9297–9299] и FAQ приложения [9306–9313] (§6.2).

/** Видимая категория: активна, и активна её корневая (для подкатегории). */
async function findVisibleCategory(db: Database, id: string) {
  return db
    .selectFrom('categories as c')
    .leftJoin('categories as parent', 'parent.id', 'c.parent_id')
    .select(['c.id', 'c.title', 'c.parent_id'])
    .where('c.id', '=', id)
    .where('c.is_active', '=', true)
    .where((eb) => eb.or([eb('c.parent_id', 'is', null), eb('parent.is_active', '=', true)]))
    .executeTakeFirst();
}

/**
 * Экран категории: корневая — с активными подкатегориями (миниатюра — пресет `thumb`,
 * без картинки — плейсхолдер [9299]); подкатегория — без детей. `null` — не видна.
 */
export async function loadCategory(
  db: Database,
  imgproxy: ImgproxySigner,
  id: string,
): Promise<CategoryResponse | null> {
  const category = await findVisibleCategory(db, id);
  if (category === undefined) return null;
  const children =
    category.parent_id === null
      ? await db
          .selectFrom('categories')
          .select(['id', 'title', 'image_key'])
          .where('parent_id', '=', id)
          .where('is_active', '=', true)
          .orderBy('sort_order')
          .orderBy('id')
          .execute()
      : [];
  return {
    id: category.id,
    title: category.title,
    parent_id: category.parent_id,
    children: children.map((child) => ({
      id: child.id,
      title: child.title,
      image: child.image_key === null ? null : imgproxy.sources(child.image_key, 'thumb'),
    })),
  };
}

/**
 * Какие товары показывает `GET /v1/categories/:id/products`: подкатегория — свои, корневая —
 * «Все товары» всех её подкатегорий. Выключенные подкатегории отсекает видимость товара.
 * `null` — категория не видна (404).
 */
export async function categoryProductFilter(
  db: Database,
  id: string,
): Promise<ProductFilter | null> {
  const category = await findVisibleCategory(db, id);
  if (category === undefined) return null;
  return category.parent_id === null
    ? sql<boolean>`p.category_id IN (SELECT sub.id FROM categories sub WHERE sub.parent_id = ${id})`
    : sql<boolean>`p.category_id = ${id}`;
}

/** FAQ приложения [9306]: активные вопросы в порядке `sort_order`. */
export async function loadFaq(db: Database): Promise<FaqResponse> {
  const rows = await db
    .selectFrom('faq_items')
    .select(['id', 'question', 'answer_blocks'])
    .where('is_active', '=', true)
    .orderBy('sort_order')
    .orderBy('id')
    .execute();
  return {
    items: rows.map((row) => ({
      id: row.id,
      question: row.question,
      answer_blocks: row.answer_blocks.map((block) =>
        block.type === 'paragraph'
          ? { type: 'paragraph', text: block.text }
          : { type: 'bullets', items: [...block.items] },
      ),
    })),
  };
}
