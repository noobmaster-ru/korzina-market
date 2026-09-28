// «Товар» [9301; прокручено на 437 — 9302; шторка контактов поверх — 9303] (PLAN §2.2, §5.1,
// §12.5 «Товар»): этап 3.4. Состав: ScreenHeader B (назад, название по центру экрана, сердце) →
// ProductGallery → PriceCard → SectionCard «ОПИСАНИЕ» → SupplierBlock «ПОСТАВЩИК». Шаблон
// презентационный: данные, тексты (TEXTS.md «Товар и контакты», «Назад») и колбэки — пропсами.
// Галерея — слотом: приложение кладёт ProductGallery (Embla грузится только в чанке товара,
// §5.3) или ProductGallerySkeleton. Шторка контактов (SupplierContactsSheet) — у приложения,
// `?sheet=contacts` (§5.1). BottomNav — в корневом лэйауте.
import { Heart } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { PriceCard } from '../../cards/PriceCard.tsx';
import { SectionCard, SectionText } from '../../cards/SectionCard.tsx';
import { SupplierBlock, type SupplierBlockProps } from '../../cards/SupplierBlock.tsx';
import { IconButton } from '../../controls/IconButton.tsx';
import { cx } from '../../lib/cx.ts';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { Skeleton } from '../../misc/Skeleton.tsx';
import { ScreenHeader } from '../../navigation/ScreenHeader.tsx';
import { hasStateText } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export interface ProductScreenProps extends Omit<TabScreenProps, 'children' | 'title'> {
  /** Название товара (h1): по центру экрана, в одну строку + … [9301]. */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера: «Назад». */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /**
   * Сердце справа в шапке — переключатель избранного [9301]: `pressed` — товар в избранном
   * (глиф залит `favorite`), подпись постоянная («В избранное»).
   */
  favorite: { pressed: boolean; 'aria-label': string; onClick?: () => void };
  /** Галерея: ProductGallery (при загрузке — ProductGallerySkeleton). */
  gallery: ReactNode;
  /** Цена «1 700 ₽»; нет — загрузка: скелетон на месте карточки цены. */
  price?: ReactNode;
  /** Старая цена — рядом с ценой (§19 п. 32) [ждём скрин]. */
  oldPrice?: ReactNode;
  /** «ОПИСАНИЕ» и текст [9302]; нет описания — карточки нет [уточнить]. */
  description?: { label: ReactNode; text: ReactNode } | undefined;
  /** «ПОСТАВЩИК»: имя и кнопки «Контакты поставщика» / «Ассортимент поставщика» [9302]. */
  supplier?: SupplierBlockProps | undefined;
  /**
   * Текст вместо страницы: товара нет или он не загрузился. Скриншота нет — заглушка приложения
   * (TEXTS.md) на высоте пустого «Избранного» [9295] [уточнить].
   */
  stateText?: ReactNode;
}

/** Карточки под галереей: 358 шириной (16–374), через 11,67 (§12.5 «Товар», 9302). */
const CARD = 'mt-[11.67px] w-358';

export function ProductScreen({
  title,
  backLabel,
  onBack,
  favorite,
  gallery,
  price,
  oldPrice,
  description,
  supplier,
  stateText,
  contentClassName,
  ...props
}: ProductScreenProps) {
  const { 'aria-label': favoriteLabel, pressed, onClick: onFavorite } = favorite;
  return (
    <TabScreen
      {...props}
      // Низ страницы: на 9302 (прокрутка 437) от низа «Поставщика» (996) до низа кадра — 159,67,
      // у TabScreen снизу 106 — ещё 53,67 здесь. Считаем, что 9302 прокручен до конца [уточнить].
      contentClassName={cx('pb-[53.67px]', contentClassName)}
    >
      {/* Шапка 15,33–59,33: круги 44 в 10 и 334, заголовок по центру экрана (§12.5 «Товар»). */}
      <ScreenHeader
        variant="B"
        title={title}
        backLabel={backLabel}
        onBack={onBack}
        action={
          <IconButton
            icon={Heart}
            pressed={pressed}
            aria-label={favoriteLabel}
            onClick={onFavorite}
          />
        }
        className="mt-[15.33px]"
      />
      {hasStateText(stateText) ? (
        // С 236 (cap ≈240): 176,67 под шапкой (низ 59,33).
        <EmptyState className="mt-[176.67px] px-10">{stateText}</EmptyState>
      ) : (
        <div className="flex flex-col items-center">
          {/* Галерея 14–376 × 72,67–604,67 — 13,33 под шапкой (§12.5, замер 9301, 9302). */}
          <div className="mt-[13.33px]">{gallery}</div>
          {/* PriceCard 18–372, через 10 от галереи (9302: 177,67–237,67). */}
          {price === undefined ? (
            <Skeleton className="mt-10 h-60 w-354 rounded-22" />
          ) : (
            <PriceCard className="mt-10" oldPrice={oldPrice}>
              {price}
            </PriceCard>
          )}
          {description !== undefined && (
            <SectionCard label={description.label} className={CARD}>
              <SectionText>{description.text}</SectionText>
            </SectionCard>
          )}
          {supplier !== undefined && <SupplierBlock {...supplier} className={CARD} />}
        </div>
      )}
    </TabScreen>
  );
}
