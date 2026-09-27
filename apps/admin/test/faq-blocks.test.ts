import { adminFaqItemCreateSchema } from '@tema/contracts';
import { describe, expect, it } from 'vitest';
import {
  convertBlock,
  emptyBlock,
  FAQ_BLOCKS_MAX,
  normalizeBlocks,
  previewText,
  validateBlocks,
} from '../src/lib/faq-blocks.ts';

describe('блоки ответа FAQ', () => {
  it('пустые блоки для редактора', () => {
    expect(emptyBlock('paragraph')).toEqual({ type: 'paragraph', text: '' });
    expect(emptyBlock('bullets')).toEqual({ type: 'bullets', items: [''] });
  });

  it('абзац ↔ список без потери текста', () => {
    const paragraph = { type: 'paragraph' as const, text: 'Первый\n\n  второй  ' };
    const bullets = convertBlock(paragraph, 'bullets');
    expect(bullets).toEqual({ type: 'bullets', items: ['Первый', 'второй'] });
    expect(convertBlock(bullets, 'paragraph')).toEqual({
      type: 'paragraph',
      text: 'Первый\nвторой',
    });
    expect(convertBlock(emptyBlock('paragraph'), 'bullets')).toEqual({
      type: 'bullets',
      items: [''],
    });
    expect(convertBlock(paragraph, 'paragraph')).toBe(paragraph);
  });

  it('перед отправкой: пробелы по краям, пустые пункты и блоки убираются', () => {
    const draft = [
      { type: 'paragraph' as const, text: '  Как оплатить?  ' },
      { type: 'paragraph' as const, text: '   ' },
      { type: 'bullets' as const, items: [' Картой ', '', '  ', 'Звёздами'] },
      { type: 'bullets' as const, items: ['', ' '] },
    ];
    const clean = normalizeBlocks(draft);
    expect(clean).toEqual([
      { type: 'paragraph', text: 'Как оплатить?' },
      { type: 'bullets', items: ['Картой', 'Звёздами'] },
    ]);
    // Чистые блоки проходят схему контракта создания вопроса.
    expect(
      adminFaqItemCreateSchema.safeParse({ question: 'Оплата', answer_blocks: clean }).success,
    ).toBe(true);
    expect(normalizeBlocks(undefined)).toEqual([]);
  });

  it('проверка: хотя бы один непустой блок, не больше 50', () => {
    expect(validateBlocks([emptyBlock('paragraph'), emptyBlock('bullets')])).toMatch(
      /хотя бы один/,
    );
    expect(validateBlocks(null)).toMatch(/хотя бы один/);
    expect(validateBlocks([{ type: 'paragraph', text: 'Ответ' }])).toBeNull();
    const many = Array.from({ length: FAQ_BLOCKS_MAX + 1 }, () => ({
      type: 'paragraph' as const,
      text: 'x',
    }));
    expect(validateBlocks(many)).toMatch(/50/);
  });

  it('превью — первая строка ответа', () => {
    expect(
      previewText([
        { type: 'paragraph', text: ' ' },
        { type: 'bullets', items: ['Пункт', 'второй'] },
      ]),
    ).toBe('• Пункт');
    expect(previewText([{ type: 'paragraph', text: 'Строка 1\nСтрока 2' }])).toBe('Строка 1');
    expect(previewText([{ type: 'paragraph', text: 'а'.repeat(200) }], 10)).toBe(
      `${'а'.repeat(9)}…`,
    );
    expect(previewText([])).toBe('');
  });
});
