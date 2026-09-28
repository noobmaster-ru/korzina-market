// SupplierAvatar (PLAN §12.6, §12.7): аватар поставщика. Квадрат — в строке списка поставщиков
// (SupplierList [9314, 9316, 9322]), портрет — в шапке страницы поставщика (SupplierHeaderCard
// [9317]): высота 68, ширина по пропорциям фото (§5.4 `supplier-hero`). Без картинки —
// плейсхолдер `avatar-placeholder` с иконкой `store` [9316, 7-я строка].
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { Store } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';
import { type CarouselPhoto, PhotoImage } from '../lib/photo.tsx';

/** square — строка списка; portrait — страница поставщика. */
export type SupplierAvatarShape = 'square' | 'portrait';

export interface SupplierAvatarProps extends Omit<ComponentProps<'span'>, 'children'> {
  /**
   * Картинка (пресет imgproxy, §5.4): адрес или источники `<picture>` — AVIF, затем WebP (§5.3,
   * `PhotoImage`). Нет картинки — плейсхолдер `store`.
   */
  src?: CarouselPhoto | null;
  /** Первый экран (§5.3: «для первых 4–6»): `eager` и `fetchpriority=high`; иначе `lazy`. */
  priority?: boolean;
  /**
   * Подпись картинки. По умолчанию пустая: рядом всегда стоит имя поставщика, и аватар —
   * декоративный (скринридер не повторяет имя дважды).
   */
  alt?: string;
  shape?: SupplierAvatarShape;
  /**
   * Только для портрета: пропорции фото, ширина / высота (`avatar {w, h}` из
   * `GET /v1/suppliers/:id`, §6.2). Пресет `supplier-hero` — высота 68, ширина по пропорциям
   * (§5.4). Не задано — пропорции 9317 (47,67 / 68). У квадрата не действует: там кроп
   * `supplier-thumb` 68×68.
   */
  aspectRatio?: number;
}

const SHAPES = {
  // Квадрат [9314, 9316, 9322]: фото 68,33×68,33 (205 device px) с x 26, рамка 1 px снаружи —
  // габарит 70,33 (9314: рамка 25–95,33 × 223,33–293,67). В §12.5 «аватар 68» — это фото без рамки.
  square: 'size-[70.33px]',
  // Портрет: фото высотой 68, рамка снаружи — высота 70; ширину задаёт `aspectRatio` (стиль).
  portrait: 'h-70',
} as const satisfies Record<SupplierAvatarShape, string>;

/**
 * Портрет [9317]: фото 47,67×68 (33,67–81,33 × 95,33–163,33 — 143×204 device px), рамка снаружи —
 * 49,67×70 (32,67–82,33 × 94,33–164,33). В §12.5 — «47×68» [уточнить]: это фото без рамки,
 * ширина 47,67. Это пропорции по умолчанию: плейсхолдер и фото без размеров.
 */
const PORTRAIT_PHOTO_HEIGHT = 68;
const PORTRAIT_DEFAULT_RATIO = 143 / 204;

export function SupplierAvatar({
  src,
  alt = '',
  priority = false,
  shape = 'square',
  aspectRatio,
  className,
  style,
  ...props
}: SupplierAvatarProps) {
  const spec: IconSpec = icons.supplierAvatarPlaceholder;
  // Ширина портрета — по пропорциям фото плюс рамка 1 px с двух сторон. [уточнить] Предел
  // ширины для широких логотипов на скриншотах не виден: имя справа сжимается (min-w-0).
  const ratio =
    aspectRatio !== undefined && Number.isFinite(aspectRatio) && aspectRatio > 0
      ? aspectRatio
      : PORTRAIT_DEFAULT_RATIO;
  const shapeStyle =
    shape === 'portrait' ? { width: `${PORTRAIT_PHOTO_HEIGHT * ratio + 2}px` } : undefined;
  return (
    <span
      data-shape={shape}
      data-state={src ? 'image' : 'placeholder'}
      style={{ ...shapeStyle, ...style }}
      className={cx(
        'relative inline-flex shrink-0 items-center justify-center overflow-hidden',
        SHAPES[shape],
        // Рамка 1 px #F7F7F8–#F8F8F9 на всех аватарах (фото, плейсхолдер, портрет; справа у
        // плейсхолдера 9316 — #F6F7F8) — ровная, поверх любого фото и тени: это не белый `bevel`
        // и не `border-photo` (#EFF2F6). Берём #F7F7F8: у #F8F8F9 край рамки на плейсхолдере
        // проходит порог границ, у эталона — нет. Токен `supplier-avatar-border`, [уточнить].
        'border border-supplier-avatar-border',
        // Радиус `rounded-supplier-avatar` 14 — по профилю угла фото по внешнему краю рамки (в §12.4
        // «≈12 (второй замер ≈15)» — JSDoc токена), [уточнить] PLAN §12.4.
        'rounded-supplier-avatar',
        // Тень под аватаром: 9314 — на 0,5 ниже рамки темнее карточки на 14 уровней, на 11 ниже —
        // на 8; 9316 (плейсхолдер) — сбоку в 1 px на 9, в 5 px — на 6; сверху в 1 px — на 3.
        // `shadow-control` (0 10px 16px α 0,07) даёт снизу то же, а сбоку — на 2–3 уровня светлее,
        // и край рамки на белом выходит резче эталона. Подбор по этим точкам — `shadow-supplier-avatar`
        // (13 / 7 / 8 / 5 / 3 уровня), [уточнить] PLAN §12.2.
        'shadow-supplier-avatar',
        // Плейсхолдер [9316]: `avatar-placeholder` (#F1F1F4 → #EDEEF1, §12.1). По замеру (x 36)
        // #F1F1F4 держится до 600 (фото с 587,67), дальше #F0F0F3 на 605–610, #EFEFF2 на 615,
        // #EEEFF2 на 625 — ровный градиент от верха темнее на 1 уровень, и край рамки (#F8F8F9)
        // по бокам становится границей, которой у эталона нет. Первый стоп — на 20 % (токен
        // `avatar-placeholder` по замеру), [уточнить]. Под рамкой сверху — светлая строка 1 px
        // (#FBFBFB над #F1F1F4): `inset-shadow-avatar-placeholder`, в §12.1 его нет [уточнить].
        !src && 'bg-avatar-placeholder inset-shadow-avatar-placeholder text-text-primary',
        className,
      )}
      {...props}
    >
      {src ? (
        <PhotoImage photo={src} alt={alt} priority={priority} className="size-full object-cover" />
      ) : (
        // `store` 24 со штрихом 2 (§12.6; замер 9316: глиф 49–71 × с 611, штрих 2), по центру
        // фото: центр 60 / 622 при фото 26–94,33 × 587,67–656.
        <Store
          aria-hidden
          className="shrink-0"
          size={spec.size}
          strokeWidth={spec.strokeWidth ?? iconStroke.width}
        />
      )}
    </span>
  );
}
