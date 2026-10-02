import { z } from 'zod';

// PLAN §9: импорт готовых фото после штатного pipeline, решение заказчика 02.10.2026.
// Этот контракт внутренний: админка продолжает загружать исходники через uploads/.
export const preparedImageSchema = z
  .object({
    key: z.string().regex(/^images\/[a-f0-9]{64}\.(jpg|png)$/),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    md5: z.string().regex(/^[a-f0-9]{32}$/),
    bytes: z
      .int()
      .min(1)
      .max(32 * 1024 * 1024),
    contentType: z.enum(['image/jpeg', 'image/png']),
    width: z.int().min(1).max(2048),
    height: z.int().min(1).max(2048),
    thumbhash: z.string().refine((value) => {
      const bytes = Buffer.from(value, 'base64');
      return bytes.length >= 5 && bytes.length <= 64 && bytes.toString('base64') === value;
    }, 'нужен ThumbHash в каноническом base64'),
  })
  .strict()
  .refine(
    (image) =>
      image.key === `images/${image.sha256}.${image.contentType === 'image/jpeg' ? 'jpg' : 'png'}`,
    'ключ должен соответствовать SHA-256 и формату файла',
  );

export type PreparedImage = z.infer<typeof preparedImageSchema>;
