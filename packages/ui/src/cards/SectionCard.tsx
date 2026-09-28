// SectionCard (PLAN §12.5 «Товар», §12.7 «SectionCard + LabelChip»): карточка раздела страницы
// товара — метка-чип сверху и содержимое. «ОПИСАНИЕ» — SectionCard + SectionText [9302];
// «ПОСТАВЩИК» — SupplierBlock на её основе. Карточка 358 шириной (16–374), высота — по
// содержимому (116 у однострочного описания).
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { LabelChip } from '../misc/LabelChip.tsx';

/**
 * Оформление карточек страницы товара — общее у SectionCard и SupplierActionsCard [9302, 9317]:
 * - скругление `r-24` (§12.4);
 * - заливка `bg-section-card` — почти белая с лёгким затемнением сверху и заметнее снизу
 *   (замер 9302, JSDoc градиента); в §12.1 такого градиента нет — [уточнить];
 * - фаска снизу темнее, чем `bevel`: линия `section-bevel-line` #E9ECF1 (9302: #EAEDF2 на
 *   #F6F8F9), рамка `section-border` — белый α ≈0,3 (под линией строка #F8F9F9). С `bevel`
 *   перепад линии ниже порога границ — [уточнить];
 * - тень `shadow-product-card` — темнее и длиннее `shadow-card` (у той под карточками на 10–16
 *   уровней светлее эталона; подбор по яркости в зазорах 9302 и под карточкой 9317 — JSDoc
 *   токена), [уточнить] §12.2.
 */
export const SECTION_SURFACE = cx(
  'rounded-24 shadow-product-card',
  'border border-section-border inset-shadow-section-bevel',
  // Градиент от внешнего края рамки: иначе под полупрозрачной рамкой сверху повторяется его низ.
  'bg-section-card bg-origin-border',
);

export interface SectionCardProps extends Omit<ComponentProps<'section'>, 'children'> {
  /** Текст метки: «Описание», «Поставщик» (TEXTS.md; заглавные — у LabelChip). */
  label: ReactNode;
  children: ReactNode;
}

export function SectionCard({ label, children, className, ...props }: SectionCardProps) {
  return (
    <section
      className={cx(
        // Поля: метка в 15 от левого и 17 от верхнего края (9302: чип 31 × 266,33 у карточки
        // 16 × 249,33; «Поставщик» — 31 × 394 у 16 × 377) — с рамкой `bevel` 1 px это 14 и 16.
        // Снизу 15 вместе с рамкой, остальное — у содержимого.
        'flex min-w-0 flex-col items-start px-14 pt-16 pb-14',
        SECTION_SURFACE,
        className,
      )}
      {...props}
    >
      <LabelChip>{label}</LabelChip>
      {children}
    </section>
  );
}

export interface SectionTextProps extends Omit<ComponentProps<'p'>, 'children'> {
  children: ReactNode;
}

/** Текст раздела — описание товара (§12.3 `body`, цвет `text-body`), переносится без обрезки. */
export function SectionText({ className, children, ...props }: SectionTextProps) {
  return (
    <p
      className={cx(
        // Cap на 20,67 ниже метки (9302: чип до 296,33, cap «Е» 317), от базовой линии последней
        // строки до низа карточки 37 (≈328,3 → 365,33): 21 здесь + 15 поля карточки с рамкой
        // (trim-cap в Chrome ставит cap на 1 выше, чем mt, — отсюда 21,67 и 21).
        // У эталона строка шире на 1,8 % (глифы уезжают равномерно: к концу строки 288 против
        // 283,67 в Chrome) — компенсация рендера `body` только на стенде (src/styles.css).
        'mt-[21.67px] mb-21 trim-cap type-body text-text-body',
        'whitespace-pre-line [overflow-wrap:anywhere]',
        className,
      )}
      {...props}
    >
      {children}
    </p>
  );
}
