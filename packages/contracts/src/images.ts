import { z } from 'zod';

// Картинки в ответах API (§5.3, §5.4). Клиент не знает ключей S3 и не подписывает URL:
// сервер отдаёт готовые подписанные URL imgproxy нужного пресета (@tema/storage,
// createImgproxySigner().sources) — относительные, на том же origin (`/img/…`, §4).
// Отклонение от буквы §6.2 (`avatar {key, w, h, thumbhash}`): вместо `key` — URL, ключ без
// подписи клиенту бесполезен (IMGPROXY_ONLY_PRESETS + подпись, §5.4).

/** Подписанный URL imgproxy на том же origin. */
export const imageUrlSchema = z.string().startsWith('/img/');

/** Для `srcset`: `"{x2} 2x, {x3} 3x"`. */
export const imageDensitySetSchema = z.object({
  x2: imageUrlSchema,
  x3: imageUrlSchema,
});

/**
 * Пресет в двух форматах для `<picture>`: `<source type="image/avif">`, затем WebP (§5.3).
 * Форма совпадает с `ImageSources` из @tema/storage.
 */
export const imageSourcesSchema = z.object({
  avif: imageDensitySetSchema,
  webp: imageDensitySetSchema,
});
export type ImageSourcesDto = z.infer<typeof imageSourcesSchema>;

/**
 * Фото товара или аватар поставщика: URL пресета + размеры обработанного оригинала
 * (для `width`/`height` и пропорций `supplier-hero`) + ThumbHash (base64) для заглушки.
 * Пресет задаёт маршрут: сетка — `card`, «Горячие» — `hot`, товар — `gallery`,
 * список поставщиков — `supplier-thumb`, страница поставщика — `supplier-hero` (§5.4).
 */
export const photoSchema = imageSourcesSchema.extend({
  width: z.int().positive(),
  height: z.int().positive(),
  thumbhash: z.base64(),
});
export type PhotoDto = z.infer<typeof photoSchema>;
