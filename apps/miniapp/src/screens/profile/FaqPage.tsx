import { useQuery } from '@tanstack/react-query';
import type { FaqAnswerBlockDto } from '@tema/contracts';
import { AccordionItem, AccordionItemSkeleton } from '@tema/ui';
import { FaqScreen } from '@tema/ui/screens';
import type { ReactNode } from 'react';
import { useApi } from '../../api/catalog.ts';
import { faqQuery } from '../../api/profile.ts';
import { skeletons } from '../../catalog/product-grid.tsx';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL, FAQ_TEXTS, STATE_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';

// FAQ приложения (PLAN §2.2, этап 3.7) [9306–9313]: вопросы и ответы из админки (`GET /v1/faq`),
// раскрыть можно несколько пунктов сразу. При открытии все закрыты (решение заказчика
// 28.09.2026, §19 п. 49): на 9306 первый пункт раскрыт уже нажатием. «Назад» — в «Профиль».

/** Скелетоны карточек, пока грузится список: экран до нав-бара (9306 — пять карточек). */
const SKELETONS = 5;

/** Ответ: абзацы и маркированные списки (@tema/contracts `faqAnswerBlockSchema`). */
function answer(blocks: readonly FaqAnswerBlockDto[]): ReactNode {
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

export function FaqPage() {
  const screen = useScreen('/profile/faq');
  const api = useApi();
  const { back } = useShell();
  const faq = useQuery(faqQuery(api));
  const items = faq.data?.items ?? [];

  let children: ReactNode = null;
  let stateText: string | undefined;
  if (faq.isPending) {
    children = skeletons(SKELETONS, (key) => <AccordionItemSkeleton key={key} />);
  } else if (items.length === 0) {
    stateText = faq.isError ? errorText(faq.error) : STATE_TEXTS.faqEmpty;
  } else {
    children = items.map((item) => (
      <AccordionItem key={item.id} value={item.id} question={item.question}>
        {answer(item.answer_blocks)}
      </AccordionItem>
    ));
  }

  return (
    <FaqScreen
      ref={screen.scrollRef}
      title={FAQ_TEXTS.title}
      backLabel={BACK_LABEL}
      onBack={back}
      subtitle={FAQ_TEXTS.subtitle}
      stateText={stateText}
      busy={faq.isPending}
    >
      {children}
    </FaqScreen>
  );
}
