import type { PhotoDto } from '@tema/contracts';
import type { Database } from '@tema/db';
import type { ImgproxyPreset, ImgproxySigner } from '@tema/storage';

// Картинки в DTO (§5.3, §5.4): подписанные URL пресета imgproxy + размеры обработанного
// оригинала + ThumbHash (base64) для заглушки. Ключ S3 клиент не получает (contracts/images.ts).

export interface StoredImage {
  readonly key: string | null;
  readonly width: number | null;
  readonly height: number | null;
  readonly thumbhash: Buffer | null;
}

/**
 * Фото или аватар в пресете; `null`, если картинки нет или она не готова. Полноту полей держат
 * CHECK в БД (`product_images_ready_check`, `suppliers_avatar_check`), здесь — только типы.
 */
export function photoDto(
  imgproxy: ImgproxySigner,
  image: StoredImage,
  preset: ImgproxyPreset,
): PhotoDto | null {
  const { key, width, height, thumbhash } = image;
  if (key === null || width === null || height === null || thumbhash === null) return null;
  return {
    ...imgproxy.sources(key, preset),
    width,
    height,
    thumbhash: thumbhash.toString('base64'),
  };
}

/**
 * Готовые фото товаров по порядку (`sort_order`, затем id): одним запросом на страницу списка.
 * Необработанные (`pending`) и сбойные (`failed`) не отдаются.
 */
export async function loadProductPhotos(
  db: Database,
  imgproxy: ImgproxySigner,
  productIds: readonly string[],
  preset: ImgproxyPreset,
): Promise<Map<string, PhotoDto[]>> {
  const photos = new Map<string, PhotoDto[]>();
  if (productIds.length === 0) return photos;
  const rows = await db
    .selectFrom('product_images')
    .select(['product_id', 's3_key', 'width', 'height', 'thumbhash'])
    .where('product_id', 'in', [...productIds])
    .where('status', '=', 'ready')
    .orderBy('product_id')
    .orderBy('sort_order')
    .orderBy('id')
    .execute();
  for (const row of rows) {
    const photo = photoDto(imgproxy, { key: row.s3_key, ...row }, preset);
    if (photo === null) continue;
    const list = photos.get(row.product_id);
    if (list === undefined) photos.set(row.product_id, [photo]);
    else list.push(photo);
  }
  return photos;
}
