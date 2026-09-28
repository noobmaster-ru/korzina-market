// ProductGallery (PLAN §12.5 «Товар», §12.6, §12.7): главное фото товара — свайп-карусель
// (Embla) 362×532 с PhotoDots lg [9301, 9302]. Здесь же PhotoCarousel — карусель фото, общая
// с ProductCard (там точки sm). Галерея лежит слоем выше PriceCard (`z-gallery`, §5.1): её тень
// падает на карточку цены (§12.1 `price-card-bg`).
import useEmblaCarousel from 'embla-carousel-react';
import {
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useState,
} from 'react';
import { cx } from '../lib/cx.ts';
import { Skeleton } from '../misc/Skeleton.tsx';
import { PhotoDots, type PhotoDotsSize } from './PhotoDots.tsx';

export interface PhotoCarouselProps {
  /** Адреса фото (пресет imgproxy, §5.4). Пусто — заглушка `placeholder`. */
  photos: readonly string[];
  /** Альтернативный текст фото — название товара. */
  alt: string;
  /** С какого фото начать, с нуля. */
  startIndex?: number;
  /** Точки: sm — карточка, lg — галерея. */
  dots: PhotoDotsSize;
  /** Позиция точек на фото (задаёт место, где карусель стоит). */
  dotsClassName: string;
  /** Смена текущего фото (свайп). */
  onIndexChange?: (index: number) => void;
  /**
   * Фото — декор внутри ссылки карточки: без ориентира-карусели и без подписей слайдов, `alt=""`
   * (имя ссылки дают цена и название, фото — те же, что в галерее товара). Без флага — шаблон
   * карусели WAI-ARIA APG: область с подписью, слайды «n / N», листание ←/→ с клавиатуры.
   */
  decorative?: boolean;
  /** Оверлеи поверх фото: сердце, бейджи. */
  children?: ReactNode;
}

/**
 * Карусель фото: вьюпорт Embla на всю площадь родителя, слайды по ширине вьюпорта, фото —
 * `object-cover`. Родитель задаёт размер, скругление и рамку (`relative overflow-hidden`).
 */
export function PhotoCarousel({
  photos,
  alt,
  startIndex = 0,
  dots,
  dotsClassName,
  onIndexChange,
  decorative = false,
  children,
}: PhotoCarouselProps) {
  // Свайп — §12.7 Motion «карусели — свайп». Клик после перетаскивания Embla гасит сам, поэтому
  // карусель можно класть внутрь ссылки карточки (у ссылки `draggable={false}`: иначе мышь
  // начинает нативное перетаскивание ссылки и Embla не получает drag — web.telegram.org).
  const [viewportRef, api] = useEmblaCarousel({ startIndex, loop: false });
  const [index, setIndex] = useState(startIndex);

  useEffect(() => {
    if (!api) return;
    // Начальное фото — `startIndex`; дальше — по событиям свайпа (без раскладки, например
    // в happy-dom, Embla на старте видит один снап и вернул бы 0).
    const sync = () => {
      const next = api.selectedScrollSnap();
      setIndex(next);
      onIndexChange?.(next);
    };
    api.on('select', sync).on('reInit', sync);
    return () => {
      api.off('select', sync).off('reInit', sync);
    };
  }, [api, onIndexChange]);

  if (photos.length === 0) {
    // [уточнить] Товар без фото на скриншотах не встречается: статичная заглушка §12.1. В ссылке
    // карточки — декор без подписи, в галерее — изображение с названием товара.
    return (
      <>
        <Skeleton
          variant="placeholder"
          aria-label={decorative ? undefined : alt}
          className="absolute inset-0"
        />
        {children}
      </>
    );
  }

  const image = (src: string, i: number) => (
    <img
      src={src}
      alt={decorative ? '' : alt}
      draggable={false}
      decoding="async"
      loading={i === startIndex ? 'eager' : 'lazy'}
      className="size-full object-cover select-none"
    />
  );

  // Листание с клавиатуры (APG «Carousel»): видимых стрелок на скриншотах нет, поэтому только
  // ←/→ на самой карусели. [уточнить] Вид фокуса — кольцо `accent` внутри края, как у SortSheet.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowLeft') api?.scrollPrev();
    else if (event.key === 'ArrowRight') api?.scrollNext();
    else return;
    event.preventDefault();
  };

  return (
    <>
      {decorative ? (
        <div ref={viewportRef} className="absolute inset-0 overflow-hidden">
          <div className="flex h-full touch-pan-y">
            {photos.map((src, i) => (
              // Одно и то же фото может повторяться в списке — ключ по позиции.
              // biome-ignore lint/suspicious/noArrayIndexKey: слайды не переупорядочиваются
              <div key={i} className="h-full min-w-0 shrink-0 grow-0 basis-full">
                {image(src, i)}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <section
          ref={viewportRef}
          // Шаблон карусели WAI-ARIA APG: область с подписью, слайды — группы «n / N».
          aria-roledescription="carousel"
          aria-label={alt}
          // biome-ignore lint/a11y/noNoninteractiveTabindex: карусель листается ←/→ (APG)
          tabIndex={0}
          onKeyDown={onKeyDown}
          className={cx(
            'absolute inset-0 overflow-hidden',
            'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent',
          )}
        >
          <div className="flex h-full touch-pan-y">
            {photos.map((src, i) => (
              // biome-ignore lint/a11y/useSemanticElements: слайд карусели по APG — group, не fieldset
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: слайды не переупорядочиваются
                key={i}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} / ${photos.length}`}
                className="h-full min-w-0 shrink-0 grow-0 basis-full"
              >
                {image(src, i)}
              </div>
            ))}
          </div>
        </section>
      )}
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

export interface ProductGalleryProps extends Omit<ComponentProps<'div'>, 'children'> {
  photos: readonly string[];
  /** Название товара — альтернативный текст фото. */
  alt: string;
  /** С какого фото начать, с нуля (на 9301 открыто второе). */
  startIndex?: number;
  onIndexChange?: (index: number) => void;
}

export function ProductGallery({
  photos,
  alt,
  startIndex,
  onIndexChange,
  className,
  ...props
}: ProductGalleryProps) {
  return (
    <div
      className={cx(
        // [уточнить] 362×532 на 14–376 × 72,67–604,67 (замер 9301 `row`/`col` по рамке), в §12.5 —
        // «73,7–606,3»: верх выше на 1, низ — на 1,67. Рамка 1 px `border-gallery` (#F3F7FB, замер
        // #F2F7FB…#F6F9FC), скругление `r-22`.
        'relative isolate z-gallery h-532 w-362 shrink-0 overflow-hidden rounded-22',
        'border border-border-gallery bg-placeholder',
        // Тень галереи `shadow-gallery` падает вниз на PriceCard (§12.1). Значения в PLAN нет;
        // подбор по 9301 (сбоку, под галереей и на верху PriceCard; `shadow-photo` светлее на
        // 6–10 уровней) — JSDoc токена, [уточнить].
        'shadow-gallery',
        className,
      )}
      {...props}
    >
      <PhotoCarousel
        photos={photos}
        alt={alt}
        startIndex={startIndex}
        onIndexChange={onIndexChange}
        dots="lg"
        // По центру, низ — 10 до внутреннего края рамки (§12.6: «снизу 11» — до внешнего).
        dotsClassName="bottom-10 left-1/2 -translate-x-1/2"
      />
    </div>
  );
}

export interface ProductGallerySkeletonProps extends Omit<ComponentProps<'div'>, 'children'> {}

/**
 * Загрузка галереи (§12.7 loading): скелетон с шиммером в боксе галереи — 362 × 532, рамка
 * `border-gallery`, скругление `r-22`, тот же слой `z-gallery`. [уточнить] Скриншота нет.
 */
export function ProductGallerySkeleton({ className, ...props }: ProductGallerySkeletonProps) {
  return (
    <Skeleton
      className={cx(
        'relative z-gallery h-532 w-362 rounded-22 border border-border-gallery',
        className,
      )}
      {...props}
    />
  );
}
