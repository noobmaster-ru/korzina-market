// HomeSection (PLAN §12.5, §12.7): блок главной под карточкой «ВАЖНО!» / «Оформить подписку»
// (этап 6.5, решение заказчика 30.09.2026) — «⭐ ТОП товары недели» [9451], «📦 ТОП поставщики
// недели» [9453] и «FAQ Ответы на вопросы» [9453, 9454]. Карточка во всю ширину контента (6–384),
// строка заголовка — пилюля, заголовок и шеврон, под ней содержимое блока. Прежний вид
// «Горячих предложений» [9326] — пилюля с пламенем — заменён этим (9451).
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { ChevronRight, Package, Star } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { SECTION_SURFACE } from './SectionCard.tsx';

const BADGE: IconSpec = icons.homeSectionBadge;
const CHEVRON: IconSpec = icons.homeSectionChevron;

/** Иконка пилюли: звезда — товары недели [9451], коробка — поставщики недели [9453]. */
const BADGE_ICONS = { star: Star, package: Package } as const;

export type HomeSectionIcon = keyof typeof BADGE_ICONS;

export interface HomeSectionProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** Пилюля слева от заголовка: иконка (нет — только текст, «FAQ») и текст «ТОП» / «FAQ». */
  badge: { icon?: HomeSectionIcon | undefined; label: ReactNode };
  /** Заголовок (TEXTS.md): «товары недели», «поставщики недели», «Ответы на вопросы». */
  title: ReactNode;
  /**
   * Нажатие на строку заголовка: шеврон справа и вся строка — кнопка. Нет — строка без шеврона
   * (FAQ [9453]).
   */
  onOpenAll?: (() => void) | undefined;
  /** Заголовок и шеврон приглушены (`home-section-muted`): поставщики без доступа [9453]. */
  muted?: boolean | undefined;
  children: ReactNode;
}

export function HomeSection({
  badge,
  title,
  onOpenAll,
  muted = false,
  children,
  className,
  ...props
}: HomeSectionProps) {
  const Icon = badge.icon === undefined ? undefined : BADGE_ICONS[badge.icon];
  const tone = muted ? 'text-home-section-muted' : 'text-text-primary';
  // Строка заголовка 30 в высоту, всё по центру: пилюля 28 [9451: 116–144 при строке 115–145],
  // шеврон — центр 129,67.
  const row = (
    <>
      {/*
       * Пилюля `recipe-hot-badge-lg` (градиент #FED13B → #FE3F21, как у пламени «Горячих»):
       * 9451 — 21–96 × 116–144, звезда 17 (охват 32–47), «ТОП» — глифы 52,67–84,67, cap
       * 125–135,67: `type-cta` 15,33/800. Текст — часть имени заголовка («ТОП товары недели»),
       * иконка скрыта от скринридера.
       */}
      <span className="flex h-28 shrink-0 items-center gap-[3.33px] rounded-pill recipe-hot-badge-lg px-[10.33px] type-cta">
        {Icon && (
          <Icon
            aria-hidden
            className="shrink-0"
            size={BADGE.size}
            strokeWidth={BADGE.strokeWidth ?? iconStroke.width}
          />
        )}
        {badge.label}
      </span>
      {/*
       * Заголовок через 10 от пилюли: «товары недели» — глифы 106,33–258, x-высота 126,33–136,67
       * [9451]. `section-title` 19/800 (§12.3; вес 1000 — только на стенде, компенсация
       * рендера). Без доступа [9453] — `home-section-muted`.
       */}
      <span className={cx('min-w-0 flex-1 truncate text-left type-section-title', tone)}>
        {title}
      </span>
      {onOpenAll && (
        // Шеврон `chevron-right` 24 у правого края контента (369): охват глифа 353,67–361,67.
        <ChevronRight
          aria-hidden
          className={cx('shrink-0', tone)}
          size={CHEVRON.size}
          strokeWidth={CHEVRON.strokeWidth ?? iconStroke.width}
        />
      )}
    </>
  );
  return (
    <section
      className={cx(
        // 9451: карточка 6–384 × 100–430, r-24, поверхность — как у SectionCard (фаска снизу
        // #EBEFF3, рамка #FCFCFC, к низу темнее). Поля 15 вместе с рамкой 1 px: пилюля с 21,
        // строка заголовка с 115; до карусели 12.
        'flex flex-col gap-12 p-14',
        SECTION_SURFACE,
        className,
      )}
      {...props}
    >
      <h2 className="flex">
        {onOpenAll ? (
          <button
            type="button"
            onClick={onOpenAll}
            className="flex h-30 min-w-0 flex-1 items-center gap-10 pressable"
          >
            {row}
          </button>
        ) : (
          <span className="flex h-30 min-w-0 flex-1 items-center gap-10">{row}</span>
        )}
      </h2>
      {children}
    </section>
  );
}
