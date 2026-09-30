// FilterCard (PLAN §12.5, §12.7): карточка фильтра над списком поставщиков [9314; с выбором —
// 9446]: метка «Категории» (LabelChip accent), заголовок «Все категории» / «3 выбрано»,
// подзаголовок и кнопка «Фильтры» (PrimaryButton filter) — она открывает шторку
// CategoryPickerSheet. С выбором под текстом — чипы выбранных категорий и «Сбросить» [9446].
import type { ComponentProps, ReactNode } from 'react';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { cx } from '../lib/cx.ts';
import { LabelChip } from '../misc/LabelChip.tsx';

export interface FilterChip {
  /** Ключ — id категории. */
  readonly key: string;
  /** Название категории: «Новый Год». */
  readonly label: ReactNode;
}

export interface FilterCardProps extends Omit<ComponentProps<'section'>, 'title' | 'children'> {
  /** Метка (TEXTS.md): «Категории». */
  label: ReactNode;
  /** Заголовок: «Все категории» [9314] или «3 выбрано» [9446]. */
  title: ReactNode;
  /** Подзаголовок: «Показаны все поставщики каталога» / «Поставщики с товарами выбранных категорий». */
  subtitle: ReactNode;
  /** Подпись кнопки: «Фильтры». */
  buttonLabel: ReactNode;
  /** Нажатие на «Фильтры» — открыть шторку категорий. */
  onFiltersClick?: () => void;
  /** Выбранные категории — чипы под текстом [9446]; пусто — чипов нет [9314]. */
  chips?: readonly FilterChip[];
  /** «Сбросить» — последний чип, снимает фильтр [9446]. */
  reset?: { readonly label: ReactNode; readonly onClick?: () => void };
}

/**
 * Чип выбранной категории [9446]: пилюля 31 в высоту (кайма сверху 188–189, снизу 218–219 —
 * белые, как у чипов шторки), `recipe-choice-chip` (заливка светлее к левому краю: #FBFDFE /
 * #F4F9FE), поля 10 внутри каймы: «Новый Год» — чип 26–128,67, глифы 37,33–117,5. Текст —
 * `type-faq-q` 14/900: «Н» — cap 198,33–208 (9,67), на 0,33 выше центра чипа (поле снизу 1);
 * «Обувь» 45,67 и «Сбросить» 72 в ширину — как у 14/900 с трекингом стенда 0,2.
 */
const CHIP =
  'inline-flex h-31 items-center rounded-pill recipe-choice-chip shadow-none px-10 pb-px type-faq-q';

export function FilterCard({
  label,
  title,
  subtitle,
  buttonLabel,
  onFiltersClick,
  chips = [],
  reset,
  className,
  ...props
}: FilterCardProps) {
  return (
    <section
      className={cx(
        // 10–380 × 72,67–188,67 (§12.5), r-26 (§12.4). Фон `gradient-filter-card` (§12.1). Рамка
        // 1 px светлая, но не белая: сверху #FDFDFE, слева #FBFDFE, справа #F9FBFE, снизу #F8F8F9 —
        // это белый α ≈0,6 поверх заливки; под рамкой сверху — светлая строка (#FEFEFF над
        // #FAFCFE) — `inset-shadow-filter-card`. Ни рамки, ни блика в §12.1 нет — [уточнить].
        'flex flex-col rounded-26 border border-white/60 bg-filter-card bg-origin-border',
        'inset-shadow-filter-card',
        // Тень: под карточкой темнее фона на ≈14 уровней (#E0E5EE) — `shadow-card`.
        'shadow-card',
        // Поля 15 вместе с рамкой (§12.5 «паддинг 16» — [уточнить]): метка с (25; 87,67), низ
        // подзаголовка — 173,4 при низе карточки 188,67; кнопка до 365. С чипами [9446] низ
        // карточки — 15 после нижнего ряда (259 → 274 у эталона, он на 1,33 ниже 9314).
        'p-14',
        className,
      )}
      {...props}
    >
      <div className="flex items-center gap-12">
        <div className="flex min-w-0 flex-1 flex-col items-start">
          <LabelChip variant="accent">{label}</LabelChip>
          {/* «Все категории», `text-filter-title` (#1E2A38 точно): cap 121,33–135,67, глифы
              26,33–174,67 (148,33). Строка — на 3,67 ниже метки (низ 113,67). `type-filter-title`
              20,33/900/22 — замер, в §12.3 для заголовка карточки `title-md` 20/900 [уточнить]. */}
          <h2 className="mt-[3.67px] type-filter-title text-text-filter-title">{title}</h2>
          {/* `text-filter-sub` (#798693 точно), шаг строк 15: cap 146,33, базовые линии 155,67 /
              170,67, переносится по ширине колонки до кнопки. `type-filter-sub` — 13/800
              (§12.3); 13,33/900 — только на стенде (компенсация рендера, src/styles.css). */}
          <p className="mt-4 type-filter-sub text-text-filter-sub">{subtitle}</p>
        </div>
        {/* «Фильтры» по центру строки по высоте: 106,67–154,67 при карточке 72,67–188,67. */}
        <PrimaryButton variant="filter" onClick={onFiltersClick}>
          {buttonLabel}
        </PrimaryButton>
      </div>
      {chips.length > 0 && (
        // Ряды чипов [9446]: верх 1-го — через 16 после базовой линии подзаголовка (172 → 188),
        // зазоры 9 по горизонтали и вертикали, переносятся по ширине карточки.
        // biome-ignore lint/a11y/noRedundantRoles: WebKit без role не объявляет список без маркеров
        <ul role="list" className="mt-13 flex flex-wrap gap-9">
          {chips.map((chip) => (
            <li key={chip.key} className="flex">
              {/* Цвет — на тексте: у рецепта свой цвет (чипы шторки), у этих — #253242. */}
              <span className={CHIP}>
                <span className="text-text-value">{chip.label}</span>
              </span>
            </li>
          ))}
          {reset !== undefined && (
            <li className="flex">
              <button type="button" onClick={reset.onClick} className={cx(CHIP, 'pressable')}>
                {/* «Сбросить» — `accent` (#1683FE): глифы 113,67–185,67 в чипе до 197,33. */}
                <span className="text-accent">{reset.label}</span>
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}
