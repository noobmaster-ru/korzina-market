import { useNavigate } from '@tanstack/react-router';
import { ScreenHeader } from '@tema/ui';
import { type CatalogContent, CatalogScreen } from '@tema/ui/screens';
import { type CatalogSearchMode, useCatalogSearch } from '../../catalog/catalog-search.tsx';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { WB_GUIDE_TEXTS } from '../../catalog/wb-guide-texts.ts';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL } from '../../texts.ts';

// PLAN §6.5.11: ленивые инструкции используют тот же поиск и карточки, что главная.
export function WBGuidePage({ mode }: { mode: CatalogSearchMode }) {
  const path = mode === 'product' ? '/catalog/wb-product' : '/catalog/wb-basket';
  const screen = useScreen(path);
  const navigate = useNavigate();
  const { back } = useShell();
  const cards = useProductCards(screen.tab);
  const texts = WB_GUIDE_TEXTS[mode];
  const { search, results } = useCatalogSearch(
    screen.search.q,
    screen.search.source_search,
    screen.search.basket_search,
    (q, source_search, basket_search) => {
      void navigate({
        to: path,
        search: (prev) => ({ ...prev, q, source_search, basket_search }),
        replace: true,
      });
    },
    cards.card,
    cards.compact,
    mode,
  );

  const content: CatalogContent = results ?? {
    mode: 'search',
    results: null,
    content: (
      <section className="mx-12 mt-20 rounded-16 bg-surface p-20 type-body text-text-body">
        <h2 className="type-title-md text-text-strong">{WB_GUIDE_TEXTS.instructions}</h2>
        <ol className="mt-16 flex list-decimal flex-col gap-12 pl-20">
          {texts.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="mt-16 wrap-anywhere text-text-strong">{texts.example}</p>
        <p className="mt-16">{texts.note}</p>
        <p className="mt-12 text-text-muted">{WB_GUIDE_TEXTS.contacts}</p>
      </section>
    ),
  };
  return (
    <CatalogScreen
      ref={screen.scrollRef}
      header={
        <ScreenHeader title={texts.title} backLabel={BACK_LABEL} onBack={back} className="mt-16" />
      }
      search={{ ...search, placeholder: texts.placeholder }}
      content={content}
    />
  );
}
