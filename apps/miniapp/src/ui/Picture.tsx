import type { ImageSourcesDto } from '@tema/contracts';
import { PhotoImage, type PhotoImageProps, type PhotoSources } from '@tema/ui';

// Картинка пресета imgproxy (PLAN §5.3, §5.4): `<picture>` AVIF → WebP, плотность 2x/3x. URL
// приходят от API готовыми и подписанными (@tema/contracts `imageSourcesSchema`).

export interface PictureProps extends Omit<PhotoImageProps, 'photo' | 'alt'> {
  sources: ImageSourcesDto;
  /** Пусто — картинка-декор: смысл несёт подпись рядом (плитка, карточка). */
  alt?: string;
}

const density = ({ x2, x3 }: ImageSourcesDto['webp']) => `${x2} 2x, ${x3} 3x`;

/** Картинка пресета: `PhotoImage` из `@tema/ui` с источниками `photoSources`. */
export function Picture({ sources, alt = '', ...props }: PictureProps) {
  return <PhotoImage photo={photoSources(sources)} alt={alt} {...props} />;
}

/**
 * Источники `<picture>` для `@tema/ui` (карусели ProductCard и ProductGallery, `Picture`) —
 * AVIF, затем WebP, плотность 2x/3x (§5.3).
 */
export function photoSources(sources: ImageSourcesDto): PhotoSources {
  return {
    src: sources.webp.x2,
    srcSet: density(sources.webp),
    sources: [
      { type: 'image/avif', srcSet: density(sources.avif) },
      { type: 'image/webp', srcSet: density(sources.webp) },
    ],
  };
}
