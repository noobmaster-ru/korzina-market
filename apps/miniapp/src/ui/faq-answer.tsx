import type { FaqAnswerBlockDto } from '@tema/contracts';
import type { ReactNode } from 'react';

/**
 * Ответ FAQ — абзацы и маркированные списки (@tema/contracts `faqAnswerBlockSchema`): на экране
 * FAQ [9306–9313] и в блоке FAQ главной [9454].
 */
export function faqAnswer(blocks: readonly FaqAnswerBlockDto[]): ReactNode {
  // Блоки — статичный текст по порядку из админки: место в ответе и есть ключ.
  return blocks.map((block, index) => {
    const key = `${block.type}:${index}`;
    return block.type === 'paragraph' ? (
      <p key={key}>{block.text}</p>
    ) : (
      <ul key={key}>
        {block.items.map((item, line) => (
          <li key={`${line}:${item}`}>{item}</li>
        ))}
      </ul>
    );
  });
}
