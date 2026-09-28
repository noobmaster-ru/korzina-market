// ProductCard (PLAN §12.5 «Список», «Акции», §12.6, §12.7): карточка товара в сетке — фото со
// свайп-каруселью, точками, сердцем, бейджами Hot и скидки; под фото цена (со старой ценой
// в «Акциях») и название до 2 строк. Эталоны: 9300 (сетка, Hot), 9318 (скидки, старая цена),
// 9321 (сердца в избранном), 9317 (сетка поставщика), 9319 (поиск, карточки 178).
// Ширину задаёт колонка сетки (ProductGrid), высота фото — от ширины.
// Фото листаются нативной прокруткой со scroll-snap (PLAN §3 «Карусели», §5.3): Embla — только
// в галерее товара, в сетке десятки её экземпляров нагружали бы главный поток.
import {
  type ComponentProps,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { FavoriteButton } from '../controls/FavoriteButton.tsx';
import { cx } from '../lib/cx.ts';
import { type CarouselPhoto, PhotoImage } from '../lib/photo.tsx';
import { DiscountBadge } from '../misc/DiscountBadge.tsx';
import { HotBadge } from '../misc/HotBadge.tsx';
import { OldPrice } from '../misc/OldPrice.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';
import { PhotoDots, type PhotoDotsSize } from './PhotoDots.tsx';

export interface ProductCardProps extends Omit<ComponentProps<'article'>, 'children'> {
  /**
   * Фото (пресет imgproxy `card`, §5.4): адрес или источники `<picture>` — AVIF → WebP, 2x/3x
   * (§5.3). Пусто — заглушка.
   */
  photos: readonly CarouselPhoto[];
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
   * Карточка первого экрана: первое фото `eager` и `fetchpriority=high` (§5.3: «для первых
   * 4–6»). Остальные грузятся лениво.
   */
  priority?: boolean;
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
  startIndex = 0,
  priority = false,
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
          <SnapCarousel
            photos={photos}
            startIndex={startIndex}
            priority={priority}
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
          </SnapCarousel>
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

/** Сдвиг мыши, после которого нажатие — перетаскивание, а не клик. */
const DRAG_SLOP = 4;
/** Доля ширины фото, после которой перетаскивание мышью листает на соседнее. */
const DRAG_FLIP = 0.2;
/** Предел доводки после перетаскивания: вдруг `scrollend` не придёт (WebKit). */
const SETTLE_MS = 500;

interface SnapCarouselProps {
  photos: readonly CarouselPhoto[];
  startIndex: number;
  priority: boolean;
  dots: PhotoDotsSize;
  dotsClassName: string;
  /** Оверлеи поверх фото: бейджи. */
  children?: ReactNode;
}

/**
 * Карусель фото карточки: горизонтальная прокрутка со scroll-snap по одному фото
 * (`snap-mandatory` + `snap-always`), точки — по позиции прокрутки. Палец листает нативно;
 * у мыши (web.telegram.org, Telegram Desktop) нативного свайпа нет — перетаскивание здесь же,
 * клик после него не открывает товар. Фото — декор ссылки: `alt=""`, без ориентиров карусели
 * и не в порядке Tab (имя ссылки — цена и название).
 */
function SnapCarousel({
  photos,
  startIndex,
  priority,
  dots,
  dotsClassName,
  children,
}: SnapCarouselProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(startIndex);
  const drag = useRef<{ pointerId: number; x: number; left: number } | null>(null);
  /** Было перетаскивание — следующий клик не переход по ссылке. */
  const dragged = useRef(false);
  /** Отмена ожидания доводки прошлого перетаскивания (таймер и слушатель `scrollend`). */
  const settling = useRef<(() => void) | null>(null);
  const stopSettling = () => {
    settling.current?.();
    settling.current = null;
  };

  // Начальное фото — до первой отрисовки, без анимации.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    if (viewport && startIndex > 0) viewport.scrollLeft = startIndex * viewport.clientWidth;
  }, [startIndex]);

  // Карточка ушла со страницы посреди доводки — таймер и слушатель больше не нужны.
  useEffect(() => () => settling.current?.(), []);

  if (photos.length === 0) {
    // [уточнить] Товар без фото на скриншотах не встречается: статичная заглушка §12.1, декор.
    return (
      <>
        <Skeleton variant="placeholder" className="absolute inset-0" />
        {children}
      </>
    );
  }

  const last = photos.length - 1;
  const clamp = (value: number) => Math.min(Math.max(value, 0), last);

  const onScroll = () => {
    const viewport = viewportRef.current;
    if (!viewport || viewport.clientWidth === 0) return;
    setIndex(clamp(Math.round(viewport.scrollLeft / viewport.clientWidth)));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    dragged.current = false;
    if (event.pointerType !== 'mouse' || event.button !== 0) return;
    drag.current = {
      pointerId: event.pointerId,
      x: event.clientX,
      left: event.currentTarget.scrollLeft,
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    if ((event.buttons & 1) === 0) {
      // Кнопку отпустили за пределами фото, пока захвата ещё не было: `pointerup` сюда не пришёл.
      drag.current = null;
      return;
    }
    const dx = event.clientX - start.x;
    const viewport = event.currentTarget;
    if (!dragged.current) {
      if (Math.abs(dx) < DRAG_SLOP) return;
      dragged.current = true;
      viewport.setPointerCapture(event.pointerId);
      // Пока тянут, snap выключен: иначе браузер доводит каждую программную прокрутку. Доводка
      // прошлого перетаскивания включила бы его посреди этого.
      stopSettling();
      viewport.dataset.dragging = '';
    }
    viewport.scrollLeft = start.left - dx;
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    drag.current = null;
    if (!dragged.current) return;
    const viewport = event.currentTarget;
    const width = viewport.clientWidth;
    const from = Math.round(start.left / width);
    const dx = event.clientX - start.x;
    // Отмена (`pointercancel`) приходит без координат — к ближайшему фото.
    const to =
      event.type === 'pointercancel'
        ? clamp(Math.round(viewport.scrollLeft / width))
        : clamp(Math.abs(dx) > width * DRAG_FLIP ? from - Math.sign(dx) : from);
    const reduce = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    viewport.scrollTo({ left: to * width, behavior: reduce ? 'auto' : 'smooth' });
    // Snap — обратно, когда доводка закончилась: включи его сразу, браузер прыгнул бы
    // к ближайшему фото раньше плавной доводки.
    stopSettling();
    const settle = () => {
      stopSettling();
      delete viewport.dataset.dragging;
    };
    const timer = setTimeout(settle, SETTLE_MS);
    viewport.addEventListener('scrollend', settle);
    settling.current = () => {
      clearTimeout(timer);
      viewport.removeEventListener('scrollend', settle);
    };
  };

  const onClickCapture = (event: MouseEvent<HTMLDivElement>) => {
    if (!dragged.current) return;
    dragged.current = false;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <>
      <div
        ref={viewportRef}
        // Прокручиваемый блок без фокусируемого содержимого Chrome делает остановкой Tab —
        // внутри ссылки она лишняя.
        tabIndex={-1}
        onScroll={onScroll}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={onClickCapture}
        className={cx(
          'absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden',
          'overscroll-x-contain outline-none data-dragging:snap-none',
          // Полоса прокрутки на iOS оверлейная и на эталонах не видна — скрываем везде.
          '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        )}
      >
        {photos.map((photo, i) => (
          // Одно и то же фото может повторяться в списке — ключ по позиции.
          // biome-ignore lint/suspicious/noArrayIndexKey: слайды не переупорядочиваются
          <div key={i} className="size-full shrink-0 snap-start snap-always">
            <PhotoImage
              photo={photo}
              alt=""
              priority={priority && i === startIndex}
              className="size-full object-cover select-none"
            />
          </div>
        ))}
      </div>
      {children}
      <PhotoDots
        count={photos.length}
        index={index}
        size={dots}
        className={cx('absolute z-overlay', dotsClassName)}
      />
    </>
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
