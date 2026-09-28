// FilterCard (PLAN §12.5, §12.7): карточка фильтра над списком поставщиков [9314]: метка
// «Категории» (LabelChip accent), заголовок «Все категории», подзаголовок «Показаны все
// поставщики каталога» и кнопка «Фильтры» (PrimaryButton filter) — она открывает шторку
// CategoryPickerSheet. Выбранный фильтр — [ждём скрин]: тексты приходят пропсами, вид тот же.
import type { ComponentProps, ReactNode } from 'react';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { cx } from '../lib/cx.ts';
import { LabelChip } from '../misc/LabelChip.tsx';

export interface FilterCardProps extends Omit<ComponentProps<'section'>, 'title' | 'children'> {
  /** Метка (TEXTS.md): «Категории». */
  label: ReactNode;
  /** Заголовок: «Все категории» или выбранные категории [ждём скрин]. */
  title: ReactNode;
  /** Подзаголовок: «Показаны все поставщики каталога». */
  subtitle: ReactNode;
  /** Подпись кнопки: «Фильтры». */
  buttonLabel: ReactNode;
  /** Нажатие на «Фильтры» — открыть шторку категорий. */
  onFiltersClick?: () => void;
}

export function FilterCard({
  label,
  title,
  subtitle,
  buttonLabel,
  onFiltersClick,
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
        'flex items-center gap-12 rounded-26 border border-white/60 bg-filter-card bg-origin-border',
        'inset-shadow-filter-card',
        // Тень: под карточкой темнее фона на ≈14 уровней (#E0E5EE) — `shadow-card`.
        'shadow-card',
        // Поля 15 вместе с рамкой (§12.5 «паддинг 16» — [уточнить]): метка с (25; 87,67), низ
        // подзаголовка — 173,4 при низе карточки 188,67; кнопка до 365.
        'p-14',
        className,
      )}
      {...props}
    >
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
      {/* «Фильтры» по центру карточки по высоте: 106,67–154,67 при карточке 72,67–188,67. */}
      <PrimaryButton variant="filter" onClick={onFiltersClick}>
        {buttonLabel}
      </PrimaryButton>
    </section>
  );
}
