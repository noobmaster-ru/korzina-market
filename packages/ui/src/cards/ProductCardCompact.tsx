// ProductCardCompact (PLAN §12.5, §12.7): карточка товара в карусели «Горячие предложения» на
// главной без доступа [9326] — фото 124×151 с бейджем Hot и кнопкой ♡, под ним цена и название.
// Карусель — HotCarousel (cards/HotOffersCard.tsx). Замеры — measure по ref 9326.
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { FavoriteButton } from '../controls/FavoriteButton.tsx';
import { cx } from '../lib/cx.ts';
import { HotBadge } from '../misc/HotBadge.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';
import { IMAGE_SLOT } from './CategoryTile.tsx';

export interface ProductCardCompactProps extends Omit<ComponentProps<'article'>, 'children'> {
  /** Фото (пресет `hot` 124×151, §5.4): `<img>` или `<picture>`; без него — заглушка `placeholder`. */
  image?: ReactNode;
  /** Цена, уже отформатированная: «499 ₽». */
  price: ReactNode;
  /** Название товара: до 2 строк + … (как в сетке, §12.3 `product-name`). */
  name: ReactNode;
  /** Текст бейджа (TEXTS.md): «Hot». Без него бейджа нет. */
  hot?: ReactNode;
  /** В избранном: сердце залито (FavoriteButton glass). */
  favorite: boolean;
  /** Подпись кнопки ♡ для скринридера (текста у кнопки нет). */
  favoriteLabel: string;
  onToggleFavorite?: () => void;
  /** Ссылка на страницу товара — как у ProductCard. */
  href: string;
  /** Клик по карточке (для навигации SPA — с `preventDefault`), как у ProductCard. */
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void;
}

export function ProductCardCompact({
  image,
  price,
  name,
  hot,
  favorite,
  favoriteLabel,
  onToggleFavorite,
  href,
  onOpen,
  className,
  ...props
}: ProductCardCompactProps) {
  return (
    <article
      data-favorite={favorite ? 'on' : 'off'}
      className={cx(
        // Колонка 124 обрезает тень фото (§12.2 `shadow-photo`): под фото светло-серая полоса
        // ровно 124 (9326: 41,67–165,67 и 177,33–301,33), в зазоре между карточками — фон
        // карточки #FDFDFE.
        'relative flex w-124 shrink-0 flex-col overflow-hidden',
        className,
      )}
      {...props}
    >
      {/*
       * Открытие товара — одна ссылка на фото, бейдж, цену и название, как у ProductCard: она же
       * нажимается целиком (`pressable`, §12.7) и обводится фокусом целиком. Доступное имя —
       * Hot, цена и название (фото скрыто от скринридера).
       */}
      <a href={href} onClick={onOpen} className="flex min-w-0 flex-col pressable">
        {/*
         * Фото 124×151 (§12.5) с рамкой 1px `border-photo` (замер #EFF2F6) и r16. Без фото —
         * `placeholder`. Тень `shadow-photo-hot` — темнее и длиннее `shadow-photo` (под фото
         * эталон #E7E9EC на 3,67 ниже рамки и #F1F2F3 на 26 ниже; JSDoc токена), [уточнить]
         * §12.2 `shadow-photo` для карусели.
         */}
        <div className="relative h-151 shrink-0 overflow-hidden rounded-16 border border-border-photo bg-placeholder shadow-photo-hot">
          {image && (
            <span aria-hidden className={IMAGE_SLOT}>
              {image}
            </span>
          )}
          {/*
           * Hot — в 7 от внешнего края фото (§12.5): бейдж 48,67 × 452,33 при фото 41,67 ×
           * 445,33, то есть 6 от внутреннего края рамки. Внутри ссылки — нажимается вместе
           * с фото.
           */}
          {hot !== undefined && hot !== null && (
            <HotBadge size="sm" className="absolute top-6 left-6">
              {hot}
            </HotBadge>
          )}
        </div>
        {/*
         * Цена: cap 604,67 — на 8,33 ниже фото (596,33; §12.5 «≈8,7»), «499 ₽» — глифы
         * 42,33–101. `price-sm` 21/800/1.2; цвет — замер #202A37, `text-primary` (в §12.3 у
         * `price-sm` — «price», `price-fg` #192433 на 9326 не подтвердился) [уточнить].
         * Отступ — до cap (`trim-cap`, §12.3).
         */}
        <span className="mt-[8.33px] block type-price-sm text-text-primary trim-cap">{price}</span>
        {/*
         * [уточнить] Название — под нав-баром (9326: «Костюм с / объемными…», «Укороченное /
         * пальто» видны на ≈5 %), размер и отступ не измерить; над нав-баром (628,67) его нет,
         * то есть cap ниже ≈629. Стиль сетки — `product-name` (§12.3, 16/700/17px, до 2 строк),
         * цвет `text-subtle`; строка — через 10,33 после базовой линии цены.
         */}
        <span className="mt-[10.33px] line-clamp-2 type-product-name text-text-subtle">{name}</span>
      </a>
      {/*
       * ♡ — вне ссылки (кнопка внутри ссылки недопустима), в 7 от внешнего края фото (§12.5):
       * круг 128,67–158,67 при правом крае фото 165,67, верх — 452,33.
       */}
      <FavoriteButton
        variant="glass"
        pressed={favorite}
        aria-label={favoriteLabel}
        onClick={onToggleFavorite}
        className="absolute top-7 right-7"
      />
    </article>
  );
}

/**
 * [уточнить] Загрузка (§12.7): фото-скелетон 124×151 и полоса под цену; скриншота нет.
 */
export function ProductCardCompactSkeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div className={cx('flex w-124 shrink-0 flex-col gap-10', className)} {...props}>
      <Skeleton className="h-151 rounded-16" />
      <Skeleton className="h-18 w-72 rounded-pill" />
    </div>
  );
}
