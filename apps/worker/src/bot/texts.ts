import { type Database, productIsVisible, supplierIsVisible } from '@tema/db';
import { type BotTextKey, botTextSpec, formatApproxCount } from '@tema/telegram';

// Тексты бота для задач worker (PLAN §7.1, этап 4.2): правка админки из `bot_texts`, иначе —
// текст по умолчанию из реестра @tema/telegram. Читаются на каждую задачу: правка в админке
// действует со следующего сообщения, без кэша и перезапуска.

export interface BotTextSource {
  text(key: BotTextKey): string;
}

export async function loadBotTexts(db: Database): Promise<BotTextSource> {
  const rows = await db.selectFrom('bot_texts').select(['key', 'body']).execute();
  const edits = new Map(rows.map((row) => [row.key, row.body]));
  return { text: (key) => edits.get(key) ?? botTextSpec(key).default };
}

/**
 * Числа для рекламных строк (`{SUPPLIERS}`, `{PRODUCTS}`; TEXTS.md, конфликт #2, решение
 * заказчика 29.09.2026): только то, что видно в Mini App, с округлением вниз.
 */
export async function loadCatalogCounts(
  db: Database,
): Promise<{ readonly SUPPLIERS: string; readonly PRODUCTS: string }> {
  const [suppliers, products] = await Promise.all([
    db
      .selectFrom('suppliers')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where(supplierIsVisible())
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('products')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where(productIsVisible())
      .executeTakeFirstOrThrow(),
  ]);
  return {
    SUPPLIERS: formatApproxCount(Number(suppliers.count)),
    PRODUCTS: formatApproxCount(Number(products.count)),
  };
}
