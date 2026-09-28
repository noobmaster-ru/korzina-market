// ProductCard (PLAN §12.5 «Список», «Акции», §12.6, §12.7): карточка товара в сетке — фото со
// свайп-каруселью, точками, сердцем, бейджами Hot и скидки; под фото цена (со старой ценой
// в «Акциях») и название до 2 строк. Эталоны: 9300 (сетка, Hot), 9318 (скидки, старая цена),
// 9321 (сердца в избранном), 9317 (сетка поставщика), 9319 (поиск, карточки 178).
// Ширину задаёт колонка сетки (ProductGrid), высота фото — от ширины.
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { FavoriteButton } from '../controls/FavoriteButton.tsx';
import { cx } from '../lib/cx.ts';
import { DiscountBadge } from '../misc/DiscountBadge.tsx';
import { HotBadge } from '../misc/HotBadge.tsx';
import { OldPrice } from '../misc/OldPrice.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';
import type { PhotoDotsSize } from './PhotoDots.tsx';
import { PhotoCarousel } from './ProductGallery.tsx';

export interface ProductCardProps extends Omit<ComponentProps<'article'>, 'children'> {
  /** Адреса фото (пресет imgproxy, §5.4). Пусто — заглушка. */
  photos: readonly string[];
  /** Название товара: до 2 строк + … (§12.3 `product-name`). */
  name: string;
  /** Отформатированная цена: «1 700 ₽» (валюту и формат задаёт приложение). */
  price: ReactNode;
  /** Старая цена «Акций» [9318]: зачёркнута справа от цены. */
  oldPrice?: ReactNode;
  /** Скидка в процентах — бейдж слева снизу на фото [9318]. */
  discount?: number;
  /** Текст бейджа «Hot» (TEXTS.md); нет — бейджа нет. */
  hot?: ReactNode;
  /** В избранном: сердце залито [9321]. */
  favorite: boolean;
  /** Подпись кнопки-сердца для скринридера. */
  favoriteLabel: string;
  onToggleFavorite?: () => void;
  /** Ссылка на страницу товара. */
  href: string;
  /** Клик по карточке (для навигации SPA — с `preventDefault`). */
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void;
  /** С какого фото начать карусель, с нуля. */
  startIndex?: number;
  /**
   * Вид точек: sm — сетки 9300, 9317, 9321; xs — «Акции» [9318], там точки мельче.
   * [уточнить] От чего зависит вид, по скриншотам не понять.
   */
  dots?: Extract<PhotoDotsSize, 'sm' | 'xs'>;
}

/**
 * Пилюля точек снизу в 8 от внутреннего края рамки (9300: низ 291,33 при рамке с 299,17; §12.6 —
 * «снизу 7,7» [уточнить]); справа — 8 у sm (правый край 181 при рамке с 189; §12.6 — «справа 8»)
 * и 6 у xs (9318: 183).
 */
const DOTS_POSITION = {
  sm: 'right-8 bottom-8',
  xs: 'right-6 bottom-8',
} as const satisfies Record<NonNullable<ProductCardProps['dots']>, string>;

/**
 * Фото 180 × 219,5 с рамкой: высота на 9300 — 219,67 (80,67–300,33), на 9321 — 219,33
 * (152,33–371,67), то есть дробная; в §12.5 — «180×219,3» [уточнить]. Пропорция 360 : 439 даёт
 * 219,5 при ширине 180 и ≈217,1 при 178 (поиск 9319, поля 12).
 */
const PHOTO = 'aspect-[360/439]';

export function ProductCard({
  photos,
  name,
  price,
  oldPrice,
  discount,
  hot,
  favorite,
  favoriteLabel,
  onToggleFavorite,
  href,
  onOpen,
  startIndex,
  dots = 'sm',
  className,
  ...props
}: ProductCardProps) {
  const hasOld = oldPrice !== undefined && oldPrice !== null;
  return (
    <article
      data-favorite={favorite ? 'on' : 'off'}
      className={cx(
        // Колонка обрезает тень фото (`shadow-photo` «обрезается overflow колонки», §12.2):
        // на 9321 тень под фото срезана ровно по x 190 и 200.
        'relative flex min-w-0 flex-col overflow-hidden',
        className,
      )}
      {...props}
    >
      {/* `draggable={false}`: иначе мышь (web.telegram.org, Telegram Desktop) начинает нативное
          перетаскивание ссылки и фото не листаются — Embla не получает drag. */}
      <a href={href} onClick={onOpen} draggable={false} className="flex min-w-0 flex-col pressable">
        <div
          className={cx(
            'relative isolate w-full shrink-0 overflow-hidden rounded-16',
            // Рамка 1 px `border-photo` (#EFF2F6 — замер точный), тень `shadow-photo`.
            'border border-border-photo bg-placeholder shadow-photo',
            PHOTO,
          )}
        >
          <PhotoCarousel
            // Фото — декор ссылки: её имя — цена и название, без повторов alt и ориентиров.
            decorative
            photos={photos}
            alt={name}
            startIndex={startIndex}
            dots={dots}
            dotsClassName={DOTS_POSITION[dots]}
          >
            {hot !== undefined && hot !== null && (
              // Hot [9300: 18,33–81 × 396–421,33 при фото с 10 × 387,33]: 8,33 слева и 8,67
              // сверху от внешнего края (§12.6 «отступ 8»), от внутреннего — 7,33 и 7,67.
              <HotBadge className="absolute top-[7.67px] left-[7.33px] z-overlay">{hot}</HotBadge>
            )}
            {discount !== undefined && (
              // Скидка [9318: 18,33–78,67 × 266,67–291,67 при фото до 300,33]: слева 8,33, снизу
              // 8,67 от внешнего края (§12.5: «слева 8, снизу 7,5») [уточнить].
              <DiscountBadge
                percent={discount}
                className="absolute bottom-[7.67px] left-[7.33px] z-overlay"
              />
            )}
          </PhotoCarousel>
        </div>
        <p
          className={cx(
            // Cap цены на 10 ниже фото (§12.5; замер 9300, 9318, 9321: 310 при фото до 300,33 —
            // 9,67): строка `price` lh 24, cap в ней на ≈3,67 ниже верха — отсюда mt 6,33 (строку
            // не обрезаем по cap: `truncate` срезал бы глифы). Со старой ценой строка выше на 1
            // (у OldPrice ниже базовой линии больше места): на 9318 шаг ряда 307,67 против 306,67
            // у 9300, как и здесь.
            // Трекинг 0,17 — только на стенде, см. ниже, у названия.
            'mt-[6.33px] truncate type-price',
            // [уточнить] Цвет: на 9300, 9321, 9302 цена — #202A36 (`text-primary`), в «Акциях»
            // [9318] — #192433 (`price-fg`).
            hasOld ? 'text-price-fg' : 'text-text-primary',
          )}
        >
          {price}
          {/* Зазор до старой цены 7 (9318: глифы цены до 81,00 и 268,67, старой — с 88,67 и
              276,33, то есть 7,67 и 7,67 при боковом отступе глифа ≈0,67). */}
          {hasOld && <OldPrice className="ml-7">{oldPrice}</OldPrice>}
        </p>
        <p
          className={cx(
            // Cap названия на 30 ниже cap цены (§12.5; 9300: 310 → 339): строка lh 17, cap в ней
            // на ≈2,9 ниже верха — mt 6,33 после строки цены 24. До 2 строк + … (§12.3
            // `product-name`), без обрезки по cap: `line-clamp` срезал бы выносные. Место под
            // 2 строки есть всегда: на 9300 (1 строка) и 9318 (2) шаг ряда один.
            // Текст эталона шире нашего при той же высоте глифов — на 9318 «Мужской костюм»
            // 11,33–154,67 против 11,33–149,67 в Chrome (глифы уезжают равномерно, ≈0,33 на знак;
            // у цены — ≈0,17, у описания — 0,17, у кнопок — 0,3). Это рендер SF в WebKit iOS против
            // Chrome macOS (оптический размер проверен — не он): трекинг 0,33 только на стенде
            // (src/styles.css). Без него в Chrome расходятся переносы: «Мужской спортивный /
            // костюм» против эталонного «Мужской / спортивный костюм» [9321].
            'mt-[6.33px] line-clamp-2 h-34 type-product-name text-text-subtle',
          )}
        >
          {name}
        </p>
      </a>
      {/* Сердце — вне ссылки (кнопка внутри ссылки недопустима): Ø35,67 в 9 от внешнего края
          фото сверху и справа (9300: 145,33–181 × 89,67–125,33 при фото 10–190 × 80,67), в §12.6 —
          «Ø35, 9 сверху и 10 справа» [уточнить]. */}
      <FavoriteButton
        variant="photo"
        pressed={favorite}
        aria-label={favoriteLabel}
        onClick={onToggleFavorite}
        className="absolute top-9 right-9 z-overlay"
      />
    </article>
  );
}

export interface ProductCardSkeletonProps extends Omit<ComponentProps<'div'>, 'children'> {}

/**
 * Загрузка (§12.7 loading): те же боксы, что у карточки, — фото, строка цены и две строки
 * названия — скелетоном с шиммером. [уточнить] Скриншота нет: размеры строк — по тексту
 * карточки (цена «1 700 ₽» ≈86×18, название ≈150×12 и ≈100×12).
 */
export function ProductCardSkeleton({ className, ...props }: ProductCardSkeletonProps) {
  return (
    <div aria-hidden className={cx('flex min-w-0 flex-col', className)} {...props}>
      <Skeleton className={cx('w-full rounded-16', PHOTO)} />
      <Skeleton className="mt-[9.67px] h-18 w-86 rounded-pill" />
      <Skeleton className="mt-12 h-12 w-150 rounded-pill" />
      <Skeleton className="mt-5 h-12 w-100 rounded-pill" />
    </div>
  );
}
