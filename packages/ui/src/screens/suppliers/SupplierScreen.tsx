// Страница поставщика [9317] (PLAN §2.2, §5.1, §12.5 «Поставщик»): этап 3.5. Шапки экрана нет:
// SupplierHeaderCard (пилюля «Назад», портрет, имя, описание) → SupplierActionsCard
// [Контакты поставщика] [Избранное] → ProductGrid ассортимента (сортировки в UI нет, §6.2).
// Шаблон презентационный: данные, тексты (TEXTS.md «Поставщики») и колбэки — пропсами. Шторка
// контактов (SupplierContactsSheet) — у приложения, `?sheet=contacts` (§5.1). BottomNav —
// в корневом лэйауте.
import { Heart, MessageCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { SubscribeCard, type SubscribeCardProps } from '../../cards/SubscribeCard.tsx';
import { SupplierAction, SupplierActionsCard } from '../../cards/SupplierBlock.tsx';
import {
  SupplierHeaderCard,
  type SupplierHeaderCardProps,
  SupplierHeaderCardSkeleton,
} from '../../cards/SupplierHeaderCard.tsx';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { BackPill } from '../../navigation/BackPill.tsx';
import { hasStateText, ProductResults } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

/** Шапка поставщика: имя, описание, портрет (`GET /v1/suppliers/:id`, §6.2). */
export type SupplierHeader = Pick<
  SupplierHeaderCardProps,
  'name' | 'description' | 'avatarSrc' | 'avatarAspectRatio'
>;

export interface SupplierScreenProps extends Omit<TabScreenProps, 'children'> {
  /** Шапка; нет — загрузка: скелетон шапки с той же пилюлей «Назад». */
  supplier?: SupplierHeader | undefined;
  /** Подпись пилюли (TEXTS.md): «Назад». */
  backLabel: ReactNode;
  onBack?: () => void;
  /** «Контакты поставщика» [9317]: открывает шторку контактов. */
  contacts: { label: ReactNode; onClick?: () => void };
  /**
   * «Избранное» [9317] — переключатель: `pressed` — поставщик в избранном. Вид нажатой кнопки —
   * [ждём скрин] (SupplierAction: визуально не меняется, состояние — `aria-pressed`).
   */
  favorite: { label: ReactNode; pressed: boolean; onClick?: () => void };
  /** Карточки ассортимента `ProductCard` (при загрузке — `ProductCardSkeleton`). */
  children?: ReactNode;
  /** Под сеткой: подгрузка следующей страницы (keyset по 30, §6.2). */
  footer?: ReactNode;
  /** Текст вместо сетки: товаров нет или они не загрузились (заглушки приложения, TEXTS.md). */
  productsStateText?: ReactNode;
  /** `aria-busy` сетки, пока грузится первая страница. */
  busy?: boolean;
  /**
   * Текст вместо страницы: поставщика нет (404), нет доступа (402) или не загрузилось. Остаётся
   * только «Назад» — на своём месте в шапке (32,67; 38,33). Скриншота нет [уточнить].
   */
  stateText?: ReactNode;
  /**
   * Нет доступа (решение 5): вместо страницы — «Назад» и SubscribeCard [9326] с кнопкой
   * «Оформить подписку» (шторка оплаты). Скриншота нет [уточнить], тексты — заглушки (TEXTS.md).
   */
  locked?: Omit<SubscribeCardProps, 'className'> | undefined;
}

export function SupplierScreen({
  supplier,
  backLabel,
  onBack,
  contacts,
  favorite,
  children,
  footer,
  productsStateText,
  busy,
  stateText,
  locked,
  ...props
}: SupplierScreenProps) {
  if (locked || hasStateText(stateText)) {
    return (
      <TabScreen {...props}>
        {/* Пилюля — там же, где в шапке: 16 + рамка и поле 16,67 → (32,67; 38,33). */}
        <BackPill onClick={onBack} className="mt-[38.33px] ml-[32.67px] self-start">
          {backLabel}
        </BackPill>
        {locked ? (
          // Карточка 10–380 — на 11,67 под пилюлей (76,33), как карточки страницы между собой
          // [уточнить].
          <SubscribeCard {...locked} className="mx-10 mt-[11.67px]" />
        ) : (
          // С 236 (cap ≈240), как у пустого «Избранного» [9295]: 159,67 под пилюлей (76,33).
          <EmptyState className="mt-[159.67px] px-10">{stateText}</EmptyState>
        )}
      </TabScreen>
    );
  }
  return (
    <TabScreen {...props}>
      {/* Шапка и действия — 358 шириной (16–374, §12.5 «Поставщик»): поля — на обёртке, у
          карточки действий своя ширина `w-full`. */}
      <div className="flex flex-col px-16">
        {/* Шапка 16–374 × 21,67–239 (§12.5). */}
        {supplier === undefined ? (
          <SupplierHeaderCardSkeleton
            backLabel={backLabel}
            onBack={onBack}
            className="mt-[21.67px]"
          />
        ) : (
          <SupplierHeaderCard
            {...supplier}
            backLabel={backLabel}
            onBack={onBack}
            className="mt-[21.67px]"
          />
        )}
        {/* Действия 16–374 × 250,67–360,67 — 11,67 под шапкой (§12.5). */}
        <SupplierActionsCard className="mt-[11.67px]">
          <SupplierAction icon={MessageCircle} onClick={contacts.onClick}>
            {contacts.label}
          </SupplierAction>
          <SupplierAction icon={Heart} pressed={favorite.pressed} onClick={favorite.onClick}>
            {favorite.label}
          </SupplierAction>
        </SupplierActionsCard>
      </div>
      {/* Сетка с 380,33 — 19,67 под карточкой действий; поля 10 — у ProductGrid [9317]. Текст
          состояния — 47,33 под карточкой, как под карточкой фильтра «Поставщиков» [уточнить]. */}
      <ProductResults
        gutter={10}
        footer={footer}
        stateText={productsStateText}
        busy={busy}
        className="mt-[19.67px]"
        stateClassName="mt-[47.33px]"
      >
        {children}
      </ProductResults>
    </TabScreen>
  );
}
