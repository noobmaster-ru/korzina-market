import { PictureOutlined } from '@ant-design/icons';
import type { ImageSourcesDto } from '@tema/contracts';
import { theme } from 'antd';
import type { CSSProperties } from 'react';

// Превью картинки из API (§5.4): подписанные URL imgproxy `/img/…` пресета, AVIF и WebP.
// Caddy сайта admin.<domain> проксирует /img/* в imgcache, как на app.<domain>.

export interface ImagePreviewProps {
  sources: ImageSourcesDto | null | undefined;
  width: number;
  height: number;
  alt?: string;
  /** `contain` — показать целиком (аватар `supplier-hero` с шириной по пропорциям). */
  fit?: 'cover' | 'contain';
  radius?: number;
}

function srcSet(set: { x2: string; x3: string }): string {
  return `${set.x2} 2x, ${set.x3} 3x`;
}

export function ImagePreview({
  sources,
  width,
  height,
  alt = '',
  fit = 'cover',
  radius = 6,
}: ImagePreviewProps) {
  const { token } = theme.useToken();
  const box: CSSProperties = {
    width,
    height,
    borderRadius: radius,
    background: token.colorFillTertiary,
    overflow: 'hidden',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flex: 'none',
  };
  if (!sources) {
    return (
      <span
        style={{ ...box, color: token.colorTextQuaternary }}
        role="img"
        aria-label="Нет картинки"
      >
        <PictureOutlined />
      </span>
    );
  }
  return (
    <span style={box}>
      <picture>
        <source type="image/avif" srcSet={srcSet(sources.avif)} />
        <source type="image/webp" srcSet={srcSet(sources.webp)} />
        <img
          src={sources.webp.x2}
          alt={alt}
          width={width}
          height={height}
          loading="lazy"
          decoding="async"
          style={{ width, height, objectFit: fit, display: 'block' }}
        />
      </picture>
    </span>
  );
}
