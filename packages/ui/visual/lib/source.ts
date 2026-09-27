// Чтение исходного скриншота в sRGB (PLAN §12.0): у большинства встроен Display P3,
// у 9303 и 9320 профиля нет — они уже в sRGB. sharp здесь только декодирует PNG
// (16 бит без потерь), цветовое преобразование — в icc.ts (почему — там же).
import sharp from 'sharp';
import { createSrgbConverter, parseMatrixShaperIcc } from './icc.ts';
import type { RGBAImage } from './types.ts';

export interface SourceScreenshot {
  /** Полный кадр в sRGB, RGBA 8 бит. */
  image: RGBAImage;
  /** Описание встроенного профиля или `null`, если профиля нет (файл уже в sRGB). */
  profile: string | null;
  /** Разрядность исходного PNG. */
  depth: 8 | 16;
}

export async function loadSourceSrgb(file: string): Promise<SourceScreenshot> {
  const meta = await sharp(file).metadata();
  const depth = meta.depth === 'ushort' ? 16 : 8;
  if (!meta.icc) {
    const { data, info } = await sharp(file)
      .removeAlpha()
      .toColourspace('srgb')
      .ensureAlpha(1)
      .raw()
      .toBuffer({ resolveWithObject: true });
    return {
      image: { width: info.width, height: info.height, data: new Uint8Array(data) },
      profile: null,
      depth,
    };
  }
  const profile = parseMatrixShaperIcc(meta.icc);
  // ignoreIcc: libvips не трогает цвет; rgb16 — коды как есть (8 бит растягиваются ×257).
  const { data, info } = await sharp(file, { ignoreIcc: true })
    .removeAlpha()
    .toColourspace('rgb16')
    .raw({ depth: 'ushort' })
    .toBuffer({ resolveWithObject: true });
  const pixels = info.width * info.height;
  if (info.channels !== 3 || data.byteLength !== pixels * 6) {
    throw new Error(`${file}: ожидался RGB 16 бит, получено ${info.channels} канала(ов)`);
  }
  // Uint16Array требует чётного смещения; копия — свой ArrayBuffer со смещением 0.
  const bytes = data.byteOffset % 2 === 0 ? data : new Uint8Array(data);
  const codes = new Uint16Array(bytes.buffer, bytes.byteOffset, pixels * 3);
  const rgba = createSrgbConverter(profile, 16)(codes, pixels);
  return {
    image: { width: info.width, height: info.height, data: rgba },
    profile: profile.description || 'без названия',
    depth,
  };
}
