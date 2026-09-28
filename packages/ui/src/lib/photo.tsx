// Фото (PLAN §5.3, §5.4): адрес строкой или источники `<picture>` — AVIF, затем WebP, плотность
// 2x/3x. Общее для каруселей (ProductCard, ProductGallery) и картинок приложения (плитки,
// миниатюры). Формат и адреса задаёт приложение: пакет не знает про пресеты imgproxy.

/** Источники `<picture>`: `sources` в порядке предпочтения, `src`/`srcSet` — запасной `<img>`. */
export interface PhotoSources {
  /** Адрес для `<img src>` (WebP 2x). */
  src: string;
  /** `srcset` для `<img>`: «… 2x, … 3x». */
  srcSet?: string;
  /** `<source type="image/avif" srcset>` и т. п. — браузер берёт первый поддержанный. */
  sources?: ReadonlyArray<{ type: string; srcSet: string }>;
}

/** Фото: адрес (истории, фикстуры) или источники `<picture>` (приложение). */
export type CarouselPhoto = string | PhotoSources;

export interface PhotoImageProps {
  photo: CarouselPhoto;
  /** Пусто — декор: смысл несёт подпись рядом (цена и название карточки). */
  alt: string;
  /** `eager` и `fetchpriority=high` — первый экран (§5.3: «для первых 4–6»); иначе `lazy`. */
  priority?: boolean;
  /** Размеры для резервирования места (§5.3), если бокс не задан снаружи. */
  width?: number;
  height?: number;
  className?: string;
}

/**
 * `<img>` или `<picture>` с источниками. `draggable={false}`: мышь не начинает нативное
 * перетаскивание картинки — карусели листают фото сами.
 */
export function PhotoImage({
  photo,
  alt,
  priority = false,
  width,
  height,
  className,
}: PhotoImageProps) {
  const { src, srcSet, sources } = typeof photo === 'string' ? { src: photo } : photo;
  const img = (
    <img
      src={src}
      srcSet={srcSet}
      alt={alt}
      width={width}
      height={height}
      draggable={false}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'auto'}
      className={className}
    />
  );
  if (!sources || sources.length === 0) return img;
  return (
    // `<picture>` — блок на весь слайд: размер и `object-cover` задаёт `<img>` внутри.
    <picture className="block size-full">
      {sources.map((source) => (
        <source key={source.type} type={source.type} srcSet={source.srcSet} />
      ))}
      {img}
    </picture>
  );
}
