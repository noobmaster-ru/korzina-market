// Формы jsonb-колонок. kysely-codegen подставляет эти типы в src/generated/db.ts
// (scripts/codegen.ts). На вставке и обновлении jsonb передаётся строкой JSON.stringify(…):
// pg превращает JS-массив в литерал массива PostgreSQL ('{…}'), а не в JSON, и jsonb-массив
// без stringify не записать. Тип вставки поэтому — string.

/**
 * Блок ответа FAQ приложения (§9 `faq_items.answer_blocks`, скрины 9306–9313): абзац или
 * маркированный список. Та же форма — в контракте `faqAnswerBlockSchema` (@tema/contracts).
 */
export type FaqAnswerBlock =
  | { readonly type: 'paragraph'; readonly text: string }
  | { readonly type: 'bullets'; readonly items: readonly string[] };
