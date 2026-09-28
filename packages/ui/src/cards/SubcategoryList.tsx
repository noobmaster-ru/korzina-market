// SubcategoryList и SubcategoryRow (PLAN §12.5, §12.7): белая карточка-список подкатегорий на
// экране категории [9299, 9298 — тот же экран, прокручен на 72,67]. Строка — миниатюра 64 и
// подпись; первая строка «Все товары» — иконбокс с `package` и акцентный вес. Разделителей
// и шевронов на скриншотах нет. Замеры — measure по refs 9299 и 9298.
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { Package } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { Skeleton } from '../misc/Skeleton.tsx';
import { IMAGE_SLOT } from './CategoryTile.tsx';

export interface SubcategoryListProps extends ComponentProps<'ul'> {
  /** Строки SubcategoryRow (первая — `variant="all"`). */
  children: ReactNode;
}

export function SubcategoryList({ children, className, ...props }: SubcategoryListProps) {
  return (
    <ul
      className={cx(
        // Замер 9299: карточка 14–376 (362, поле 14 — §12.4) с 137, белая (#FFFFFE), r32 (§12.4:
        // 31–32). Низ под нав-баром — не виден. Отступы: слева 18,67 (миниатюры с 32,67),
        // сверху 22,67 (первая с 159,67) — §12.5; справа 18,67 и снизу 22,67 — [уточнить]
        // (не видно; справа ограничивает перенос: «Джемперы и кардиганы» — в 2 строки [9298]).
        // Строки через 14: шаг 78 (159,67 / 237,67 / 315,67 / 393,67 / 471,67). В §12.5 — 78,3,
        // замер по пяти строкам — ровно 78: [уточнить] §12.5.
        'flex flex-col gap-14 rounded-32 bg-surface px-[18.67px] pt-[22.67px] pb-[22.67px]',
        // Тень в описании карточки нет, но по бокам эталон темнее фона (9299: x 13 #E7ECF3, x 377
        // #E7ECF2 при фоне #ECF0F6) — это `shadow-card` (§12.2): расхождение ≤ 2 уровней.
        'shadow-card',
        className,
      )}
      {...props}
    >
      {children}
    </ul>
  );
}

/** item — подкатегория; all — первая строка «Все товары». */
export type SubcategoryRowVariant = 'item' | 'all';

/**
 * Корень компонента — кнопка строки: на неё идут `ref`, `className`, `data-variant` и остальные
 * пропсы. `<li>` вокруг — служебная обёртка без стилей, только для семантики списка (строки
 * лежат в `<ul>` SubcategoryList).
 */
export interface SubcategoryRowProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Подпись (контент каталога, TEXTS.md «Категория»): «Все товары», «Блузки и рубашки». */
  children: ReactNode;
  variant?: SubcategoryRowVariant;
  /**
   * Миниатюра (пресет `thumb` 64×64, §5.4): `<img>` или `<picture>`, `alt=""`. Без неё —
   * заглушка `placeholder` [9299 «Большие размеры»]. У `all` не используется.
   */
  image?: ReactNode;
}

/**
 * Подпись `type-list-lg` — размер по замеру (22,5, в §12.3 22 — JSDoc токена), [уточнить]:
 * - размер 22,5: cap «Б» 16,0 (у 22 px в Chrome — 15,67);
 * - вес — PLAN 500 / акцент 800 (`type-list-lg-accent`); эталон плотнее, 600 / 880 — только на
 *   стенде (компенсация рендера, src/styles.css): «Блузки
 *   и рубашки» — глифы 192,0 и заливка полосы cap 10808 device px (22,5/600 в Chrome — 191,33
 *   и 10776; 22/500 — 182,33 и 8547), «Большие размеры» — 196,0 и 11426 (195,33 и 11442),
 *   «Все товары» — 129,33 и 9234 (22,5/850 — 128,33 и 8950);
 * - lh 25 (§12.3): две строки «Джемперы и / кардиганы» — cap 488 и 513 [9298].
 * Цвет — замер #202A36 (`text-primary`). До 2 строк (§12.3), дальше — многоточие.
 * Подпись на 1 px выше центра миниатюры: cap «Все товары» 183,33 (по центру было бы 184,33).
 */
const LABEL = 'min-w-0 line-clamp-2 -translate-y-1 type-list-lg text-text-primary';

/** Бокс слева (64 r16) и вес подписи по варианту. */
const VARIANTS = {
  // Миниатюра 64 r16, рамки нет; без картинки — `placeholder` (замер #DDE1E8, Δ1).
  item: {
    box: 'relative overflow-hidden bg-placeholder',
    label: '',
  },
  // Иконбокс 64 r16 [9299]: заливка — замер #EFF0F5, `iconbox-neutral` #EFF1F5 (Δ1).
  // `package` 32 (§12.6) `accent` #1684FE, по центру: охват 51,67–77,67 × 177,33–206.
  all: {
    box: 'flex items-center justify-center bg-iconbox-neutral text-accent',
    label: 'type-list-lg-accent',
  },
} as const satisfies Record<SubcategoryRowVariant, { box: string; label: string }>;

export function SubcategoryRow({
  children,
  variant = 'item',
  image,
  type = 'button',
  className,
  ...props
}: SubcategoryRowProps) {
  const v = VARIANTS[variant];
  const spec: IconSpec = icons.allProducts;
  return (
    <li>
      <button
        type={type}
        data-variant={variant}
        className={cx(
          // Строка 64 (миниатюра), подпись по центру миниатюры (−1 px, ниже). Подпись через 20
          // (§12.5 «≈20»): глифы с 118,33 при правом крае миниатюры 96,67 (боковой отступ глифа
          // ≈1,67).
          'flex w-full items-center gap-20 text-left pressable',
          className,
        )}
        {...props}
      >
        <span className={cx('size-64 shrink-0 rounded-16', v.box)}>
          {variant === 'all' ? (
            <Package
              aria-hidden
              size={spec.size}
              strokeWidth={spec.strokeWidth ?? iconStroke.width}
            />
          ) : (
            image && (
              <span aria-hidden className={IMAGE_SLOT}>
                {image}
              </span>
            )
          )}
        </span>
        <span className={cx(LABEL, v.label)}>{children}</span>
      </button>
    </li>
  );
}

/**
 * [уточнить] Загрузка (§12.7): строка-скелетон — миниатюра 64 и полоса под подпись; скриншота
 * нет. Высота строки та же (64), ширина полосы — как у короткой подписи.
 */
export function SubcategoryRowSkeleton({ className, ...props }: ComponentProps<'li'>) {
  return (
    <li className={cx('flex items-center gap-20', className)} {...props}>
      <Skeleton className="size-64 rounded-16" />
      <Skeleton className="h-16 w-160 rounded-pill" />
    </li>
  );
}
