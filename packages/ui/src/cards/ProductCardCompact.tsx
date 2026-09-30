// ProductCardCompact (PLAN §12.5, §12.7): карточка товара в карусели «ТОП товары недели» на
// главной [9451; прежде — «Горячие предложения», 9326] — фото 124×151 с кнопкой ♡, под ним цена
// и название. Бейджа Hot нет: в блоке все товары — Hot (решение заказчика 30.09.2026, вид 9451).
// Карусель — HotCarousel. Замеры — measure по ref 9451 и 9326.
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { FavoriteButton } from '../controls/FavoriteButton.tsx';
import { cx } from '../lib/cx.ts';
import { Skeleton } from '../misc/Skeleton.tsx';
import { IMAGE_SLOT } from './CategoryTile.tsx';

export interface ProductCardCompactProps extends Omit<ComponentProps<'article'>, 'children'> {
  /** Фото (пресет `hot` 124×151, §5.4): `<img>` или `<picture>`; без него — заглушка `placeholder`. */
  image?: ReactNode;
  /** Цена, уже отформатированная: «499 ₽». */
  price: ReactNode;
  /** Название товара: до 2 строк + … (`product-name-sm`). */
  name: ReactNode;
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
       * Открытие товара — одна ссылка на фото, цену и название, как у ProductCard: она же
       * нажимается целиком (`pressable`, §12.7) и обводится фокусом целиком. Доступное имя —
       * цена и название (фото скрыто от скринридера).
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
        </div>
        {/*
         * Цена: cap 604,67 — на 8,33 ниже фото (596,33; §12.5 «≈8,7»), «499 ₽» — глифы
         * 42,33–101. `price-sm` 21/800/1.2; цвет — замер #202A37, `text-primary` (в §12.3 у
         * `price-sm` — «price», `price-fg` #192433 на 9326 не подтвердился) [уточнить].
         * Отступ — до cap (`trim-cap`, §12.3).
         */}
        <span className="mt-[8.33px] block type-price-sm text-text-primary trim-cap">{price}</span>
        {/*
         * Название [9451]: «Трикотажный / костюм» — cap 341, базовые линии 350 / 364, то есть
         * cap на 9,67 ниже базовой линии цены (331,33): строка 14 — с 7. `product-name-sm`
         * 13/800/14px, `text-subtle`, до 2 строк + … («…ртка с…»). Место под 2 строки есть
         * всегда, как у ProductCard: иначе высота блока зависела бы от названий, и плитки
         * под ним сдвигались бы, когда скелетоны сменяются товарами.
         */}
        <span className="mt-7 line-clamp-2 h-28 type-product-name-sm text-text-subtle">{name}</span>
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
 * Загрузка (§12.7): те же боксы, что у карточки, — фото 124×151, строка цены и две строки
 * названия, — поэтому блок не меняет высоту, когда приходят товары. Строка цены — тот же текст
 * `price-sm` с обрезкой по cap (высота — по шрифту платформы), полоса скелетона — поверх неё.
 * [уточнить] Скриншота нет: длина полос — по тексту карточки (цена ≈72, название ≈110 и ≈80).
 */
export function ProductCardCompactSkeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div aria-hidden className={cx('flex w-124 shrink-0 flex-col', className)} {...props}>
      <Skeleton className="h-151 rounded-16" />
      <div className="relative mt-[8.33px] type-price-sm trim-cap">
        {'\u00A0'}
        <Skeleton className="absolute inset-y-0 left-0 w-72 rounded-pill" />
      </div>
      <div className="mt-7 flex h-28 flex-col gap-4 py-2">
        <Skeleton className="h-10 w-110 rounded-pill" />
        <Skeleton className="h-10 w-80 rounded-pill" />
      </div>
    </div>
  );
}
