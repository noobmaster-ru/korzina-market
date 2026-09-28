// ScreenHeader (PLAN §12.5, §12.7): строка шапки экрана с кнопкой «назад» и заголовком.
// - A — заголовок слева, справа опционально действие (сортировка): список 9300, «Акции» 9318,
//   «Поставщики» 9314, категория 9299 (строка под поиском) и 9298 (прокручено);
// - B — заголовок по центру, справа действие (сердце «в избранное»): товар 9301;
// - C — круг 42 в (16; 20) и крупный заголовок по центру: «Настройки» 9305, FAQ 9306.
// PageSubtitle — подзаголовок по центру под шапкой C (FAQ 9306), экспортируется отсюда же.
// Компонент — только строка: её место по вертикали (15,33 от верха, под поиском и т. п.) задаёт
// экран через `className`, как у остальных блоков.
import { ArrowLeft } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { IconButton } from '../controls/IconButton.tsx';
import { cx } from '../lib/cx.ts';

export type ScreenHeaderVariant = 'A' | 'B' | 'C';

export interface ScreenHeaderProps extends Omit<ComponentProps<'header'>, 'title' | 'children'> {
  variant?: ScreenHeaderVariant;
  /** Заголовок экрана (h1): название категории, товара, «Настройки»… Обрезается в 1 строку. */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера (TEXTS.md: «Назад»). */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /**
   * Действие справа: A — IconButton сортировки (`ArrowUpDown`, 9300/9318), B — сердце
   * «в избранное» (9301). В C действия нет (на 9305/9306 справа пусто).
   */
  action?: ReactNode;
}

interface VariantSpec {
  /** Строка: высота, поля. */
  readonly row: string;
  /** Заголовок: стиль текста и положение. */
  readonly title: string;
  readonly back: 44 | 42;
}

const VARIANTS = {
  // Замер 9300/9318/9314 (строка 15,33–59,33) и 9299 (76,33–120,33): круг 44 слева в 10,
  // действие справа в 12 (334–378). Заголовок `title-lg` 22/900 `text-strong` (#182232):
  // cap «А» 29,33–45 — 15,67, по центру строки (37,17 при 37,33). Глиф «Б»/«П» с 63,33,
  // «Ж» — 62,33, «А» — 62,67: текст с 62 — через 8 от круга. [уточнить] В §12.5 «заголовок
  // через 10» — это до глифа, а не до бокса текста.
  // `type-title-lg` — по замеру 22,5/900/1.15 (в §12.3 22/900: на эталонах текст на 2,5 % шире —
  // JSDoc токена, [уточнить]).
  A: {
    row: 'h-44 gap-8 pr-12 pl-10',
    title: 'min-w-0 flex-1 truncate type-title-lg text-text-strong',
    back: 44,
  },
  // Замер 9301: круги 44 в 10 и 334 (справа 12), заголовок `title-sm` 18/900 `text-strong`:
  // cap «Р» 30,67–43,33 (12,67 — ровно 18px), «Рубашка» 153,67–236,67 — центр 195,17, то есть
  // по центру экрана, а не промежутка между кнопками (194). Поэтому заголовок стоит поверх
  // строки с симметричными полями 64 (54 + зазор 8 и 56 + 8): обрезка до кнопок, центр — 195.
  // `type-title-sm` — по замеру 18,5/900/1.15 («Рубашка» 83 против 80,67 у 18 px; в §12.3
  // 18/900), [уточнить].
  B: {
    row: 'h-44 justify-between pr-12 pl-10',
    title: cx(
      'pointer-events-none absolute inset-x-64 truncate text-center',
      'type-title-sm text-text-strong',
    ),
    back: 44,
  },
  // Замер 9305/9306 (§12.5): круг 42 в (16; 20), заголовок `title-page` 28/900 по центру:
  // cap «Н» 31–51 (20 — 28,4px), центр «Настройки» 195,17, «FAQ» — 195,33; центр cap (41)
  // совпадает с центром круга (41). Поля заголовка симметричные: 16 + 42 + 8 = 66.
  // Здесь наоборот: Chrome 28px шире эталона — «Настройки» 155,33 против 151,67, «FAQ» 53,67
  // против 52,67, а высота cap та же (20). Это трекинг −0,017em (−0,46 px на знак, одинаково
  // для обоих слов) — в токене `title-page`; уменьшение кегля до 27,33 даёт cap 19,33 и сверку
  // хуже (p95 1,0 против 0,67). [уточнить] §12.3.
  C: {
    row: 'h-42 pl-16',
    title: cx(
      'pointer-events-none absolute inset-x-66 truncate text-center',
      'type-title-page text-text-strong',
    ),
    back: 42,
  },
} as const satisfies Record<ScreenHeaderVariant, VariantSpec>;

export function ScreenHeader({
  variant = 'A',
  title,
  backLabel,
  onBack,
  action,
  className,
  ...props
}: ScreenHeaderProps) {
  const spec: VariantSpec = VARIANTS[variant];
  return (
    <header
      data-variant={variant}
      className={cx('relative flex w-full shrink-0 items-center', spec.row, className)}
      {...props}
    >
      <IconButton icon={ArrowLeft} size={spec.back} aria-label={backLabel} onClick={onBack} />
      <h1 className={spec.title}>{title}</h1>
      {variant !== 'C' && action}
    </header>
  );
}

export interface PageSubtitleProps extends ComponentProps<'p'> {}

/**
 * PageSubtitle (§12.7, вторая партия): подзаголовок по центру под шапкой C — FAQ [9306]:
 * «Короткие ответы о каталоге, поставщиках и / подписке.» `page-subtitle` 14/800/19px,
 * `text-muted-2` (#74808F — замер точный). Базовые линии 90 / 109 (§12.5), строки 32–357,67 —
 * ширина по родителю (поля экрана 16: 358), переносится по словам.
 */
export function PageSubtitle({ className, ...props }: PageSubtitleProps) {
  return (
    // `type-page-subtitle` — 14/800/19px (§12.3). Строки на 1,3 % шире 14 px в Chrome (325,67
    // против 321,67) — кегль 14,17 только на стенде (компенсация рендера, src/styles.css).
    <p className={cx('text-center type-page-subtitle text-text-muted-2', className)} {...props} />
  );
}
