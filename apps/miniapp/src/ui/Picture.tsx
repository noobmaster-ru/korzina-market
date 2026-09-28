import type { ImageSourcesDto } from '@tema/contracts';

// Картинка пресета imgproxy (PLAN §5.3, §5.4): `<picture>` AVIF → WebP, плотность 2x/3x. URL
// приходят от API готовыми и подписанными (@tema/contracts `imageSourcesSchema`).

export interface PictureProps {
  sources: ImageSourcesDto;
  /** Пусто — картинка-декор: смысл несёт подпись рядом (плитка, карточка). */
  alt?: string;
  /** Размеры для резервирования места (§5.3), если бокс не задан снаружи. */
  width?: number;
  height?: number;
  /** Первый экран — `eager` и `fetchpriority=high` для первых 4–6 картинок (§5.3). */
  priority?: boolean;
  className?: string;
}

const density = ({ x2, x3 }: ImageSourcesDto['webp']) => `${x2} 2x, ${x3} 3x`;

export function Picture({ sources, alt = '', width, height, priority, className }: PictureProps) {
  return (
    <picture>
      <source type="image/avif" srcSet={density(sources.avif)} />
      <source type="image/webp" srcSet={density(sources.webp)} />
      <img
        src={sources.webp.x2}
        srcSet={density(sources.webp)}
        alt={alt}
        width={width}
        height={height}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding="async"
        draggable={false}
        className={className}
      />
    </picture>
  );
}

/**
 * Один URL фото для компонентов, которые принимают строку (ProductCard: карусель фото). WebP —
 * его понимают все клиенты Telegram; плотность — по экрану.
 * [уточнить] AVIF в сетке: у PhotoCarousel в `packages/ui` нет `<picture>` (этап 3.3).
 */
export function photoUrl(sources: ImageSourcesDto, dpr = globalThis.devicePixelRatio ?? 2): string {
  return dpr > 2 ? sources.webp.x3 : sources.webp.x2;
}
