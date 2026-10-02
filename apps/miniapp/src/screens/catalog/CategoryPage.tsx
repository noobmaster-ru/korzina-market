import { useQuery } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { SubcategoryRow, SubcategoryRowSkeleton } from '@tema/ui';
import { type CategoryContent, CategoryScreen } from '@tema/ui/screens';
import { useBootstrap } from '../../api/bootstrap.ts';
import { categoryQuery, useApi } from '../../api/catalog.ts';
import { ApiError } from '../../api/client.ts';
import { useCatalogSearch } from '../../catalog/catalog-search.tsx';
import { categoryFromTree } from '../../catalog/categories.ts';
import { CategoryIcon } from '../../catalog/category-icons.tsx';
import { useProductCards } from '../../catalog/product-cards.tsx';
import { skeletons } from '../../catalog/product-grid.tsx';
import { useScreen } from '../../shell/screen-context.tsx';
import { useShell } from '../../shell/shell-context.ts';
import { BACK_LABEL, CATALOG_TEXTS, STATE_TEXTS } from '../../texts.ts';
import { errorText } from '../../ui/error-text.ts';
import { Picture } from '../../ui/Picture.tsx';

// Категория (PLAN §2.2, этап 3.3) [9299; прокручено — 9298]: поиск → «назад» и название →
// «Все товары» и подкатегории. Строки и заголовок — сразу из дерева bootstrap, миниатюры —
// с `/v1/categories/:id` (пресет `thumb`). Поиск на месте — `?q=` (§19 п. 38), выдача заменяет
// список. Список товаров открывается в стеке таба: `/$tab/c/$categoryId/$subId`; «Все товары» —
// сама категория (`$subId` = `$categoryId`): сервер отдаёт товары всех её подкатегорий.

/** Строк-скелетонов без дерева категорий (открыли по ссылке до данных старта). */
const ROW_SKELETONS = 6;
/** Миниатюры первого экрана: на 9299 видно 6 подкатегорий. */
const FIRST_SCREEN_ROWS = 6;

export function CategoryPage() {
  const screen = useScreen('/$tab/c/$categoryId/');
  const { tab } = screen;
  const { categoryId } = screen.params;
  const boot = useBootstrap().data;
  const api = useApi();
  const navigate = useNavigate();
  const cards = useProductCards(tab);
  const { back } = useShell();

  const tree = boot ? categoryFromTree(boot.catalog.categories, categoryId) : undefined;
  const category = useQuery({ ...categoryQuery(api, categoryId), placeholderData: tree });
  // Миниатюры не загрузились — строки из дерева всё равно ведут в списки; 404 — категории нет.
  const notFound = category.error instanceof ApiError && category.error.status === 404;
  const data = category.data ?? (notFound ? undefined : tree);
  const { search, results } = useCatalogSearch(
    screen.search.q,
    screen.search.source_search,
    screen.search.basket_search,
    (q, source_search, basket_search) => {
      void navigate({
        to: '/$tab/c/$categoryId',
        params: { tab, categoryId },
        search: (prev) => ({ ...prev, q, source_search, basket_search }),
        replace: true,
      });
    },
    cards.card,
    cards.compact,
  );

  const open = (subId: string) =>
    void navigate({
      to: '/$tab/c/$categoryId/$subId',
      params: { tab, categoryId, subId },
    });

  let content: CategoryContent;
  if (results !== undefined) {
    content = results;
  } else if (data !== undefined) {
    content = {
      mode: 'list',
      rows: [
        <SubcategoryRow key="all" variant="all" onClick={() => open(categoryId)}>
          {CATALOG_TEXTS.allProducts}
        </SubcategoryRow>,
        ...data.children.map((child, index) => (
          <SubcategoryRow
            key={child.id}
            image={
              child.image ? (
                <Picture sources={child.image} priority={index < FIRST_SCREEN_ROWS} />
              ) : (
                <CategoryIcon title={child.title} priority={index < FIRST_SCREEN_ROWS} />
              )
            }
            onClick={() => open(child.id)}
          >
            {child.title}
          </SubcategoryRow>
        )),
      ],
    };
  } else if (category.isError) {
    content = {
      mode: 'list',
      rows: null,
      stateText: errorText(category.error, STATE_TEXTS.categoryNotFound),
    };
  } else {
    content = {
      mode: 'list',
      rows: skeletons(ROW_SKELETONS, (key) => <SubcategoryRowSkeleton key={key} />),
      busy: true,
    };
  }

  return (
    <CategoryScreen
      ref={screen.scrollRef}
      search={search}
      title={data?.title ?? ''}
      backLabel={BACK_LABEL}
      onBack={back}
      content={content}
    />
  );
}
