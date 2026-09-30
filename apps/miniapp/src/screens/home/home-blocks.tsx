import { useNavigate } from '@tanstack/react-router';
import type { FaqResponse, SupplierDto } from '@tema/contracts';
import { Accordion, AccordionItem, SupplierList, SupplierRow, SupplierRowSkeleton } from '@tema/ui';
import { skeletons } from '../../catalog/product-grid.tsx';
import { useSupplierFavorites } from '../../favorites/favorites.ts';
import type { Tab } from '../../navigation/tabs.ts';
import { SUPPLIERS_TEXTS } from '../../texts.ts';
import { faqAnswer } from '../../ui/faq-answer.tsx';
import { photoSources } from '../../ui/Picture.tsx';

// Содержимое нижних блоков главной (этап 6.5): «ТОП поставщики недели» [9453] и FAQ [9454].
// Отдельный чанк (HomePage грузит его лениво): блоки ниже плиток, а строки поставщиков
// и Accordion (Base UI) иначе попали бы в стартовый бюджет §5.3.

/** Строк в блоке «ТОП поставщики» (решение заказчика 30.09.2026) — и скелетонов на загрузку. */
const TOP_SUPPLIERS = 3;

/** Три поставщика недели: строки как в «Поставщиках» [9314]; `undefined` — скелетоны. */
export function TopSuppliersList({
  suppliers,
  tab,
}: {
  suppliers: readonly SupplierDto[] | undefined;
  tab: Tab;
}) {
  const navigate = useNavigate();
  const favorites = useSupplierFavorites();
  return (
    <SupplierList aria-busy={suppliers === undefined || undefined}>
      {suppliers
        ? suppliers.slice(0, TOP_SUPPLIERS).map((supplier) => (
            <SupplierRow
              key={supplier.id}
              name={supplier.name}
              description={supplier.description ?? undefined}
              avatarSrc={supplier.avatar ? photoSources(supplier.avatar) : null}
              favorite={favorites.isFavorite(supplier.id)}
              favoriteLabel={SUPPLIERS_TEXTS.favoriteLabel}
              onFavoriteChange={() => favorites.toggle(supplier.id)}
              onOpen={() =>
                void navigate({
                  to: '/$tab/s/$supplierId',
                  params: { tab, supplierId: supplier.id },
                })
              }
            />
          ))
        : skeletons(TOP_SUPPLIERS, (key) => <SupplierRowSkeleton key={key} />)}
    </SupplierList>
  );
}

/** Пункты FAQ приложения на главной [9454]: вид `home`, раскрыть можно несколько сразу. */
export function FaqList({ items }: { items: FaqResponse['items'] }) {
  return (
    <Accordion variant="home">
      {items.map((item) => (
        <AccordionItem key={item.id} value={item.id} variant="home" question={item.question}>
          {faqAnswer(item.answer_blocks)}
        </AccordionItem>
      ))}
    </Accordion>
  );
}
