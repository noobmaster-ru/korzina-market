// CategoryTile и CategoryGrid (PLAN §12.3, §12.5, §12.7): плитки разделов каталога на главной
// [9294] и в каталоге [9297] — картинка на всю плитку и подпись сверху слева; сетка в 3 колонки.
// Замеры — measure по refs 9294, 9297 (координаты — в историях).
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { Skeleton } from '../misc/Skeleton.tsx';

/**
 * Картинка на весь бокс: `<img>` или `<picture>` (AVIF → WebP, `loading`/`fetchpriority` —
 * §5.3) приходит слотом, компонент растягивает её (object-cover). Смысл несёт подпись, поэтому
 * обёртка картинки скрыта от скринридера.
 */
export const IMAGE_SLOT =
  'absolute inset-0 *:size-full *:object-cover [&_img]:size-full [&_img]:object-cover';

export interface CategoryTileProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Подпись (контент каталога, TEXTS.md «Плитки»): «Поставщики», «Одежда для детей». */
  children: ReactNode;
  /**
   * Картинка плитки (пресет `tile`, §5.4), `alt=""`: подпись — текстом. Без картинки плитка
   * залита `placeholder` [9294 «Новый Год»].
   */
  image?: ReactNode;
}

/**
 * Подпись масштабируется вместе с плиткой. Замер: на главной [9294] плитка шире каталожной
 * [9297] в 1,047 раза (118,67 против 113,33), и во столько же шире подписи: «Поставщики» —
 * глифы 95,67 и 91,67, «Мужчинам» — 83,0 и 79,0, «Новый Год» — 82,33 и 78,67; отступы глифов
 * от угла — 10,0 и 9,33–9,67. В каталоге это `tile` 14/1.05 (§12.3), на главной — 14,66.
 * Размеры — в долях ширины плитки (`cqw`, плитка — контейнер): шрифт 14/113,33, отступ сверху
 * 6,6/113,33, по бокам 8/113,33. [уточнить] §12.3: `tile` 14 — только в каталоге. Стиль —
 * `type-tile` (вес 800, lh 1.05, §12.3), размер перекрывает `text-[…cqw]`. Эталон плотнее
 * («Новый Год» в каталоге — глифы 78,67 и заливка 3928 device px, у 800 в Chrome — 77,33 и 3500) —
 * вес 850 только на стенде (компенсация рендера, src/styles.css).
 */
const LABEL =
  'absolute inset-x-0 top-0 px-[7.06cqw] pt-[5.82cqw] type-tile text-[12.353cqw] text-text-tile line-clamp-2 wrap-break-word';

export function CategoryTile({
  children,
  image,
  type = 'button',
  className,
  ...props
}: CategoryTileProps) {
  return (
    <button
      type={type}
      data-image={image ? 'on' : 'off'}
      className={cx(
        // Плитка 5:6: 118,67×142,33 на главной, 113,33×136 в каталоге (§5.4 `tile`). r16 (§12.4).
        // Ширину задаёт колонка сетки. Заглушка без картинки — `placeholder`: замер #DDE1E8
        // (§12.1 #DCE1E8, Δ1).
        '@container relative block aspect-[5/6] w-full overflow-hidden rounded-16 bg-placeholder text-left pressable',
        // Тень `shadow-tile`: в §12 не описана, вокруг плиток и в зазорах эталон темнее фона
        // (подбор по 9294 и 9297, ±3 уровня — JSDoc токена), [уточнить] §12.2.
        'shadow-tile',
        className,
      )}
      {...props}
    >
      {image && (
        <span aria-hidden className={IMAGE_SLOT}>
          {image}
        </span>
      )}
      {/*
       * Подпись `text-tile` #111827 (замер точно), ≤ 2 строк + …: «Косметика и / парфюмер…»
       * [9297] — слово длиннее строки переносится по буквам (`overflow-wrap: break-word`), третья
       * строка уходит в многоточие.
       */}
      <span className={LABEL}>{children}</span>
    </button>
  );
}

/**
 * Загрузка (§12.7): плитка-скелетон того же размера, без подписи. На скриншотах нет — [уточнить]
 * (статичный скелетон главной — §5.3: «плитки `#DCE1E8`»).
 */
export function CategoryTileSkeleton({ className, ...props }: ComponentProps<'div'>) {
  return <Skeleton className={cx('aspect-[5/6] w-full rounded-16', className)} {...props} />;
}

/** home — главная [9294], поля 10; catalog — каталог [9297], поля 18 (§12.4, §12.5). */
export type CategoryGridVariant = 'home' | 'catalog';

export interface CategoryGridProps extends ComponentProps<'div'> {
  variant: CategoryGridVariant;
  /** Плитки CategoryTile (или CategoryTileSkeleton при загрузке). */
  children: ReactNode;
}

const GRID_VARIANTS = {
  // 9294: колонки x 10 / 135,67 / 261,33 по 118,67 — зазор 7, поля 10 (§12.5).
  home: 'px-10',
  // 9297: колонки x 18 / 138,33 / 258,67 по 113,33 — зазор 7, поля 18 (§12.5).
  catalog: 'px-18',
} as const satisfies Record<CategoryGridVariant, string>;

export function CategoryGrid({ variant, children, className, ...props }: CategoryGridProps) {
  return (
    <div
      data-variant={variant}
      className={cx(
        // Ряды через 8: каталог 88,33 / 232,33 / 376,33 / 520,33 (136 + 8); на главной 365 /
        // 515,67 — 142,33 + 8,33 (высота 142,4 округляется до сетки device px).
        'grid grid-cols-3 gap-x-7 gap-y-8',
        GRID_VARIANTS[variant],
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
