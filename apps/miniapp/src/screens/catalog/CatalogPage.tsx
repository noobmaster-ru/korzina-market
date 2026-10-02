import { useNavigate } from '@tanstack/react-router';
import { type CatalogContent, CatalogScreen } from '@tema/ui/screens';
import { useCatalogSearch } from '../../catalog/catalog-search.tsx';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { WB_GUIDE_TEXTS } from '../../catalog/wb-guide-texts.ts';
import { useScreen } from '../../shell/screen-context.tsx';

// Решение заказчика, PLAN §6.5.11: в первой вкладке два входа в поиск WB с инструкциями.
// Прежний поиск на месте и адреса каталога сохранены; категории остаются на главной.

export function CatalogPage() {
  const screen = useScreen('/catalog');
  const { tab } = screen;
  const navigate = useNavigate();
  const cards = useProductCards(tab);

  const { search, results } = useCatalogSearch(
    screen.search.q,
    screen.search.source_search,
    screen.search.basket_search,
    (q, source_search, basket_search) => {
      void navigate({
        to: '/catalog',
        search: (prev) => ({ ...prev, q, source_search, basket_search }),
        replace: true,
      });
    },
    cards.card,
    cards.compact,
  );

  const content: CatalogContent = results ?? {
    mode: 'search',
    results: null,
    content: (
      <section className="mx-12 mt-20 flex flex-col gap-16" aria-labelledby="wb-menu-title">
        <div>
          <h1 id="wb-menu-title" className="type-title-page text-text-strong">
            {WB_GUIDE_TEXTS.title}
          </h1>
          <p className="mt-10 type-body text-text-muted">{WB_GUIDE_TEXTS.intro}</p>
        </div>
        {(['product', 'basket'] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            aria-label={WB_GUIDE_TEXTS[mode].action}
            className="flex min-h-140 w-full items-center gap-16 rounded-16 bg-placeholder p-20 text-left shadow-tile pressable"
            onClick={() =>
              void navigate({
                to: mode === 'product' ? '/catalog/wb-product' : '/catalog/wb-basket',
              })
            }
          >
            <img
              src={`/catalog-icons/${mode === 'product' ? 'shirt' : 'bag'}.svg`}
              alt=""
              width={64}
              height={64}
              className="shrink-0"
            />
            <span className="min-w-0">
              <span className="block type-title-md text-text-strong">
                {WB_GUIDE_TEXTS[mode].action}
              </span>
              <span className="mt-10 block type-body text-text-body">
                {WB_GUIDE_TEXTS[mode].summary}
              </span>
            </span>
          </button>
        ))}
      </section>
    ),
  };

  return <CatalogScreen ref={screen.scrollRef} search={search} content={content} />;
}
