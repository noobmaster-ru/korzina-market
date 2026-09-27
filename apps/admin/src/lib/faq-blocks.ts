import type { FaqAnswerBlockDto } from '@tema/contracts';

// Редактор ответа FAQ приложения (§11, скрины 9306–9313): абзацы и маркированные списки,
// `faq_items.answer_blocks` = `faqAnswerBlockSchema[]` из @tema/contracts. Пока модератор
// печатает, в форме лежат «черновые» блоки (пустые строки допустимы, иначе новое поле исчезало
// бы при вводе); перед отправкой `normalizeBlocks` их чистит, `validateBlocks` проверяет.

export type FaqBlock = FaqAnswerBlockDto;
export type FaqBlockType = FaqBlock['type'];

/** Пределы `adminFaqItemCreateSchema`: от 1 до 50 блоков. */
export const FAQ_BLOCKS_MAX = 50;

export function emptyBlock(type: FaqBlockType): FaqBlock {
  return type === 'paragraph' ? { type, text: '' } : { type, items: [''] };
}

/**
 * Смена типа без потери текста: абзац → список (строка абзаца — пункт), список → абзац
 * (пункты через перевод строки).
 */
export function convertBlock(block: FaqBlock, type: FaqBlockType): FaqBlock {
  if (block.type === type) {
    return block;
  }
  if (block.type === 'paragraph') {
    const items = block.text.split('\n').map((line) => line.trim());
    const filled = items.filter(Boolean);
    return { type: 'bullets', items: filled.length > 0 ? filled : [''] };
  }
  return { type: 'paragraph', text: block.items.join('\n') };
}

/** Чистовые блоки для API: без пробелов по краям, без пустых пунктов и пустых блоков. */
export function normalizeBlocks(blocks: readonly FaqBlock[] | null | undefined): FaqBlock[] {
  const result: FaqBlock[] = [];
  for (const block of blocks ?? []) {
    if (block.type === 'paragraph') {
      const text = block.text.trim();
      if (text) {
        result.push({ type: 'paragraph', text });
      }
    } else {
      const items = block.items.map((item) => item.trim()).filter(Boolean);
      if (items.length > 0) {
        result.push({ type: 'bullets', items });
      }
    }
  }
  return result;
}

/** Текст ошибки для поля формы или `null`, если ответ можно сохранить. */
export function validateBlocks(blocks: readonly FaqBlock[] | null | undefined): string | null {
  const normalized = normalizeBlocks(blocks);
  if (normalized.length === 0) {
    return 'Добавьте хотя бы один абзац или список с текстом';
  }
  if (normalized.length > FAQ_BLOCKS_MAX) {
    return `Не больше ${FAQ_BLOCKS_MAX} блоков`;
  }
  return null;
}

/** Первая строка ответа — для списка вопросов. */
export function previewText(blocks: readonly FaqBlock[], maxLength = 120): string {
  const first = normalizeBlocks(blocks)[0];
  const text = !first ? '' : first.type === 'paragraph' ? first.text : `• ${first.items[0]}`;
  const line = text.split('\n')[0] ?? '';
  return line.length > maxLength ? `${line.slice(0, maxLength - 1)}…` : line;
}
