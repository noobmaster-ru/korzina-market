// SegmentedTabs (PLAN §12.5, §12.7): два таба «Избранного» со счётчиками — «Товары» и
// «Поставщики» (TEXTS.md). Эталоны: 9295 (оба «0», активны «Товары»), 9321 («2», активны
// «Товары»), 9322 («2», активны «Поставщики»). Панели (сетка товаров, список поставщиков)
// рисует экран; связь — через `panelId` таба (aria-controls).
import { type ComponentProps, type KeyboardEvent, type ReactNode, useRef } from 'react';
import { cx } from '../lib/cx.ts';
import { Badge } from '../misc/Badge.tsx';

export interface SegmentedTab<V extends string = string> {
  value: V;
  /** Подпись таба (TEXTS.md: «Товары», «Поставщики»). */
  label: ReactNode;
  /** Число в счётчике (Badge tab). */
  count: number;
  /** id кнопки таба — на него ссылается панель (`aria-labelledby`). */
  id?: string;
  /** id панели этого таба — для aria-controls. */
  panelId?: string;
}

export interface SegmentedTabsProps<V extends string = string>
  extends Omit<ComponentProps<'div'>, 'children' | 'onChange' | 'defaultValue'> {
  /** Ровно два таба, как на скриншотах. */
  tabs: readonly [SegmentedTab<V>, SegmentedTab<V>];
  /** Выбранный таб (контролируемый компонент: состояние хранит экран, §5.1 — в URL). */
  value: V;
  onValueChange?: (value: V) => void;
}

/**
 * Активный таб — `recipe-primary`, все его части по замеру 9295 (JSDoc токенов, [уточнить]
 * PLAN §12.1/§12.2):
 * - заливка `gradient-primary` — база в пять стопов и два белых пятна (подбор по 52 тыс.
 *   device-пикселей таба; три стопа PLAN справа от середины темнее эталона на 7–13 уровней).
 *   Остаток: у эталона верхние 10 px синее на 3–6 уровней по G/B, нижние — темнее на 2–4, а косая
 *   «стеклянная» полоса блика наклонена — слоями белых пятен это не передать;
 * - свечение `glow-tab` 0 17px 29px α .3 (в PLAN 0 15px 27px α .27 — слабее и выше);
 * - нижний ободок полупрозрачный rgba(100,140,195,.25), а не ровный #3C93EC PLAN;
 * - у подписи тень 1 px вниз без размытия, как у цифры активного Badge tab.
 */
const ACTIVE = 'recipe-primary';

/**
 * Неактивный таб — замер 9295 (`measure col 300 --tol 0`): рамка 1px белая (76,33–77,33), под
 * ней ещё строка белого (#FCFEFE на 77,33–78,33), снизу линия `tab-inactive-bevel-line` #DCE9F6
 * (128,33–129,33) — фаска темнее `bevel-line` и с бликом сверху: `inset-shadow-tab-inactive`
 * [уточнить]. Заливка `gradient-tab-inactive`. Под табом тень: страница темнее на 14 уровней
 * у низа таба (131) и на 5 — на 150, сбоку (8 px от края) — на 2; так ложится прежняя
 * `shadow-input` PLAN — токен `shadow-tab-inactive` (§12.2 для табов тень не задаёт; у поля
 * поиска тень по замеру этапа 3 шире) [уточнить].
 */
const INACTIVE = cx(
  'border border-white bg-origin-border bg-tab-inactive shadow-tab-inactive text-text-muted-strong',
  'inset-shadow-tab-inactive',
);

export function SegmentedTabs<V extends string = string>({
  tabs,
  value,
  onValueChange,
  className,
  ...props
}: SegmentedTabsProps<V>) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  // Клавиатура по шаблону WAI-ARIA Tabs: стрелки влево/вправо, Home/End — фокус и выбор.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    const next =
      event.key === 'ArrowRight'
        ? index === last
          ? 0
          : index + 1
        : event.key === 'ArrowLeft'
          ? index === 0
            ? last
            : index - 1
          : event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? last
              : -1;
    const tab = tabs[next];
    if (!tab) return;
    event.preventDefault();
    refs.current[next]?.focus();
    onValueChange?.(tab.value);
  };

  return (
    <div
      role="tablist"
      // Замер 9295: табы 10–190 и 200–380 × 76,33–130,33 — два по 180×54, зазор 10 (§12.5).
      className={cx('grid grid-cols-2 gap-10', className)}
      {...props}
    >
      {tabs.map((tab, index) => {
        const selected = tab.value === value;
        return (
          <button
            key={tab.value}
            ref={(node) => {
              refs.current[index] = node;
            }}
            id={tab.id}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={tab.panelId}
            tabIndex={selected ? 0 : -1}
            onClick={() => onValueChange?.(tab.value)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cx(
              // Скругление `r-20` (§12.4, «табы»). Подпись и счётчик — группой по центру таба:
              // «Товары» 53,33–113,67 и счётчик 122,67–147,67 (центр группы 100,5 при центре таба
              // 100), зазор глиф → счётчик 9 (у бокса текста — 8,67).
              'flex h-54 min-w-0 items-center justify-center gap-[8.67px] rounded-20 pressable',
              // Подпись `type-tab` 15,33/900/1 (в §12.3 15/900 — JSDoc токена, [уточнить]): cap «Т»
              // с 98,33 — по центру таба. Активный — `recipe-primary` (текст `on-accent`),
              // неактивный — INACTIVE, текст `text-muted-strong` #52606F (замер точный).
              'type-tab',
              selected ? ACTIVE : INACTIVE,
            )}
          >
            <span className="min-w-0 truncate">{tab.label}</span>
            {/* Счётчик — часть доступного имени таба: «Товары 2». */}
            <Badge variant="tab" active={selected} count={tab.count} />
          </button>
        );
      })}
    </div>
  );
}
