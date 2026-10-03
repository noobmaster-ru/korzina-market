// SearchField (PLAN §12.6, §12.7): поле поиска с лупой. Два варианта:
// - default — каталог [9297, 9328], категория [9299, 9298], избранное [9295, 9321, 9322];
// - hero — в синем хедере главной [9294, 9326, 9319, свернутый — 9325].
// Очистка — опциональная кнопка (решение заказчика 03.10.2026, PLAN §6.5.12).
import { iconStroke, icons } from '@tema/ui-tokens';
import { Search, X } from 'lucide-react';
import { type ComponentProps, useRef } from 'react';
import { cx } from '../lib/cx.ts';
import { useMergedRef } from '../lib/use-merged-ref.ts';

export type SearchFieldVariant = 'default' | 'hero';

export interface SearchFieldProps extends Omit<ComponentProps<'input'>, 'type' | 'size'> {
  variant?: SearchFieldVariant;
  onClear?: () => void;
  clearLabel?: string;
  /**
   * Плейсхолдер (TEXTS.md): «Поиск», в избранном — «Найти в избранном». Без `aria-label`
   * он же становится доступным именем поля, поэтому обязателен: плейсхолдер есть на всех
   * скриншотах, а поле без имени скринридер не назовёт.
   */
  placeholder: string;
}

interface VariantSpec {
  /** Корень-обёртка: габарит, фон, рамка, тень. */
  readonly box: string;
  /** Лупа: положение, цвет, штрих. */
  readonly icon: string;
  readonly iconStroke: number;
  /**
   * Поле ввода: отступ текста слева и снизу. Снизу — потому что на эталонах текст выше центра
   * поля: cap «П» 35–48 при поле 16–68,33 (центр cap на 1,33 выше, чем у нашего input) и 87,67–
   * 100,67 при hero 65–125 (на 1,67 выше).
   */
  readonly input: string;
}

const VARIANTS = {
  // Замер 9297/9299/9295 (`measure col 200 --tol 0`): белое поле с 16 (10), линия фаски
  // `bevel-line` #EEF1F6 на 66,33–67,33 (60,33–61,33) и под ней белая рамка до 68,33 (62,33) —
  // высота 52,33 вместе с рамкой, как у IconButton 44 (фаска внутри рамки). [уточнить] В §12.6
  // «h 51,3» (§12.5 «16–67,3») — это до конца линии фаски, без нижней белой рамки. Скругление —
  // `r-20` (§12.4: замер 19,3–20; по углу 9297 ≈19). Тень `shadow-input` — по замеру этапа 3
  // шире и плотнее PLAN (JSDoc токена).
  // Лупа: круг 28–45,67 × 26–43,67 на 9299 (30–47,67 × 32–49,67 на 9297) — бокс 24 в
  // (15,83; 13,83) от угла поля, внутри рамки 1 — (14,83; 12,83); штрих ≈2 (ядро 1,33 + два AA-пикселя), а не 2,33 как у
  // hero и кнопок 44. Цвет `icon-search-field` #98A2AA на всех пяти скринах — темнее
  // `icon-search` #A2ACB0 из §12.1 (у hero — ровно #A2ACB0), [уточнить].
  // Текст: глиф «П» с 71 на 9297 (59 от края поля), у «Н» — 69 на 9295 (тоже 59); input — с
  // 57,33 от края (рамка 1 + 56,33), остальное — боковой отступ глифа.
  default: {
    box: 'h-[52.33px] rounded-20 bevel bg-surface shadow-input',
    icon: 'left-[14.83px] top-[12.83px] text-icon-search-field',
    iconStroke: iconStroke.width,
    input: 'pb-[2.67px] pl-[56.33px]',
  },
  // Замер 9294/9326/9319: белое поле 16–374 × 65–125 (358×60) без фаски и тени — под ним
  // сразу brand-blue. Скругление ≈21 по углу 9294 (§12.4 `r-22`, замер 21,3–21,8) — `r-22`.
  // Лупа: круг 35,33–53,67 × 84,33–102,67 — бокс 24 в (17,5; 17,5), штрих 2,33 (как у кнопок 44,
  // `icons.button44`), цвет `icon-search` #A2ACB0. Текст «П» с 84 — 68 от края поля.
  hero: {
    box: 'h-60 rounded-22 bg-surface',
    icon: 'left-[17.5px] top-[17.5px] text-icon-search',
    iconStroke: icons.button44.strokeWidth,
    input: 'pb-[3.33px] pl-[66.33px]',
  },
} as const satisfies Record<SearchFieldVariant, VariantSpec>;

export function SearchField({
  variant = 'default',
  className,
  placeholder,
  'aria-label': ariaLabel,
  enterKeyHint = 'search',
  onClear,
  clearLabel,
  ref: outerRef,
  ...props
}: SearchFieldProps) {
  const spec: VariantSpec = VARIANTS[variant];
  const ref = useRef<HTMLInputElement>(null);
  const mergedRef = useMergedRef(ref, outerRef);
  return (
    // Корень — label: тап по любому месту поля (и по лупе) ставит фокус в input. `className`
    // идёт на корень (внешние отступы, ширина), остальные пропсы и `ref` — на input.
    <label
      data-variant={variant}
      className={cx('relative flex min-w-0 cursor-text', spec.box, className)}
    >
      <Search
        aria-hidden
        className={cx('pointer-events-none absolute', spec.icon)}
        size={icons.button44.size}
        strokeWidth={spec.iconStroke}
      />
      <input
        ref={mergedRef}
        type="search"
        enterKeyHint={enterKeyHint}
        placeholder={placeholder}
        aria-label={ariaLabel ?? placeholder}
        className={cx(
          // `type-input` 18/500 (§12.3): высота «П» 13 на 9297 и 9294, глифы на 2 % шире 18 px
          // в Chrome — кегль 18,33 только на стенде (компенсация рендера). Введённый текст — `text-primary` #202A36 (9319
          // «Штаны»), плейсхолдер — `text-placeholder` #AAB2BB.
          'h-full w-full min-w-0 appearance-none truncate rounded-[inherit] bg-transparent',
          onClear ? 'pr-56' : 'pr-16',
          'type-input text-text-primary caret-black outline-none',
          'placeholder:text-text-placeholder',
          // Нативный крестик заменяет наша кнопка с доступным именем и обработчиком отмены.
          '[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none',
          // [уточнить] disabled на скриншотах нет (§12.7): текст и плейсхолдер `icon-muted`.
          'disabled:cursor-default disabled:text-icon-muted disabled:placeholder:text-icon-muted',
          spec.input,
        )}
        {...props}
      />
      {onClear && (
        <button
          type="button"
          aria-label={clearLabel}
          disabled={props.disabled}
          className="absolute right-6 top-1/2 flex size-44 -translate-y-1/2 items-center justify-center rounded-full text-icon-search-field pressable disabled:opacity-60"
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault();
            onClear();
            ref.current?.focus();
          }}
        >
          <X aria-hidden size={icons.button44.size} strokeWidth={iconStroke.width} />
        </button>
      )}
    </label>
  );
}
