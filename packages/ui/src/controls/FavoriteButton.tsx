// FavoriteButton (PLAN §12.1, §12.6, §12.7): круглая кнопка-сердце «в избранное» — переключатель
// с aria-pressed. Три места: список поставщиков (Ø42, 9314/9316/9322), фото карточки товара
// (Ø35,67, 9300/9317/9318/9319/9321) и стекло на фото карусели «Горячих» (Ø30, 9326).
// Кнопку позиционирует родитель (карточка, строка): здесь только круг и глиф.
import { icons } from '@tema/ui-tokens';
import { Heart } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

/** list — строка поставщика; photo — на фото товара; glass — на фото карусели «Горячих». */
export type FavoriteButtonVariant = 'list' | 'photo' | 'glass';

export interface FavoriteButtonProps
  extends Omit<ComponentProps<'button'>, 'children' | 'aria-label' | 'aria-pressed'> {
  /**
   * Текста у кнопки нет, поэтому подпись для скринридера обязательна. Подпись постоянная
   * («В избранное»), состояние передаёт только `aria-pressed`: у переключателя (WAI-ARIA APG
   * «Button», toggle) подпись при смене состояния не меняется, иначе скринридер прочтёт
   * «В избранном, нажата». [уточнить] Текста подписи в TEXTS.md нет.
   */
  'aria-label': string;
  /** В избранном: сердце залито `favorite` #FE4F78 [9321/9322]; дублируется в aria-pressed. */
  pressed: boolean;
  variant?: FavoriteButtonVariant;
}

interface HeartSpec {
  readonly size: number;
  readonly strokeWidth: number;
}

interface VariantSpec {
  /** Габарит круга вместе с рамкой 1px. */
  readonly box: string;
  /** Подложка в обычном состоянии (в избранном — `recipe-favorite-btn-active` у всех). */
  readonly idle: string;
  /** Добавка к рецепту в избранном. */
  readonly active: string;
  readonly heart: HeartSpec;
}

/**
 * Глиф сердца один и тот же в списке и на фото: `icons.favoriteButton` — Lucide `heart` 21 со
 * штрихом 2,67 (охват 19,67×17 на 9314, 9316, 9322, 9300, 9317, 9321; в §12.6 для списка — 22
 * со штрихом 2, JSDoc токена, [уточнить] PLAN §12.6).
 */
const HEART: HeartSpec = {
  size: icons.favoriteButton.size,
  strokeWidth: icons.favoriteButton.strokeWidth,
};

/**
 * Стекло на фото и в карусели: `bg-heart-btn-glass` — вверху белое и непрозрачное, книзу голубое
 * и полупрозрачное (сквозь него видно фото), а не ровные `heart-btn-bg` / `fav-glass-bg` из §12.1.
 * Подбор по 14 кругам со стёртым из фикстур кругом эталона — JSDoc градиента, [уточнить].
 * Линия фаски снизу на стекле темнее заливки, а не светлее, как `bevel-line` на белом (9300,
 * 9319, 9326: ≈×0,96) — цвет inset-линии `bevel` подменён на `glass-bevel-line` (чёрный α 0,045).
 */
const PHOTO_GLASS = 'bevel bg-heart-btn-glass inset-shadow-glass-bevel-line';

/**
 * На фото в избранном [9321] подложка тоже полупрозрачная — градиент рецепта подменён на
 * `favorite-btn-active-photo` (170deg, белый → розовый α 0,8; подбор — JSDoc градиента).
 */
const PHOTO_ACTIVE = '[--gradient-favorite-btn-active:var(--gradient-favorite-btn-active-photo)]';

const VARIANTS = {
  // Ø42 [9314, 9316]: круг 323–365 × 237,33–279,33 (первая строка 9314), фаска как у IconButton 44:
  // рамка 1px белая + линия `bevel-line` снизу (замер #E9EDF2), заливка белая сверху →
  // #FCFEFE. Тень `shadow-favorite-list` — не ровно `shadow-control`: тень и ореол по замеру
  // (JSDoc токена, [уточнить]); остаток: ниже 285 наша тень светлее на 2–5 уровней.
  // Глиф `heart-icon` #1D2A38 (§12.1).
  list: {
    box: 'size-42',
    idle: 'bevel shadow-favorite-list bg-linear-to-b from-surface to-surface-soft',
    active: '',
    heart: HEART,
  },
  // На фото [9300]: круг 145,33–181 × 89,67–125,33 — Ø35,67 (`sizes.photoHeart`; §12.6: Ø35),
  // от края фото 9 сверху и 9 справа (§12.6: 9 и 10) — [уточнить]. Подложка — PHOTO_GLASS.
  photo: {
    box: 'size-[35.67px]',
    idle: PHOTO_GLASS,
    active: PHOTO_ACTIVE,
    heart: HEART,
  },
  // Карусель «Горячих» [9326]: круг 128,67–158,67 × 452,33–482,33 — Ø30 (§12.5). Подложка — то же
  // стекло PHOTO_GLASS, а не `fav-glass-bg` + blur (§12.1): размытия фото сквозь круг не видно.
  // Глиф `icons.favGlass` — heart 17 со штрихом 2,5 (охват 15,67×13,67; в §12.6 размера нет).
  glass: {
    box: 'size-30',
    idle: PHOTO_GLASS,
    active: PHOTO_ACTIVE,
    heart: { size: icons.favGlass.size, strokeWidth: icons.favGlass.strokeWidth },
  },
} as const satisfies Record<FavoriteButtonVariant, VariantSpec>;

export function FavoriteButton({
  pressed,
  variant = 'list',
  type = 'button',
  className,
  ...props
}: FavoriteButtonProps) {
  const spec: VariantSpec = VARIANTS[variant];
  return (
    <button
      type={type}
      aria-pressed={pressed}
      data-variant={variant}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-round pressable',
        spec.box,
        // В избранном [9322 — список, 9321 — фото]: `recipe-favorite-btn-active` — заливка
        // 155deg белый → #FDCAD5 (замер 9322, JSDoc токена), рамка 1px белая, кольцо 4px
        // rgba(254,79,120,.14), розовое свечение,
        // глиф `favorite`. На фото кольцо тоже есть (9321: 157,33–161,33 над тёмным фото
        // #220A10 против #040001) — в §12.1 «на фото меняется только заливка», [уточнить].
        // [уточнить] Стекло в избранном (9326) на скриншотах не видно — тот же рецепт.
        // Снизу внутри круга — розовая линия 1px, «фаска» (9322 #FEC7D2, 9321 #FFC6D0) — в рецепте.
        pressed ? cx('recipe-favorite-btn-active', spec.active) : cx(spec.idle, 'text-heart-icon'),
        // [уточнить] disabled на скриншотах нет (§12.7): глиф `icon-muted`, нажатие отключено.
        'disabled:text-icon-muted',
        className,
      )}
      {...props}
    >
      {/* Глиф на всех эталонах ниже центра круга на ≈1 px (центр охвата 19,67×17 — на 1,5 ниже
          центра круга, у Lucide — на 0,44). */}
      {/* Под залитым сердцем — светлая строка 1px, как тень текста: `drop-shadow-heart-highlight`
          (9322: #FEEDF1 под глифом на заливке #FED3DD; 9321: #F2DFE0 над #E0B0B4), [уточнить]. */}
      <Heart
        aria-hidden
        className={cx('shrink-0 translate-y-1', pressed && 'drop-shadow-heart-highlight')}
        size={spec.heart.size}
        strokeWidth={spec.heart.strokeWidth}
        fill={pressed ? 'currentColor' : 'none'}
      />
    </button>
  );
}
