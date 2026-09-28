// SegmentedControl (PLAN §12.1, §12.6, §12.7): переключатель из двух сегментов — валюта
// каталога RUB / KZT в CurrencyCard «Профиля» [9296]. Выбранный сегмент — белый ползунок
// с тенью, текст `accent-text`; невыбранный — `text-muted-2`.
// Замеры 9296 (по центральной строке y 239 и столбцам, --tol 0): трек 227–360 × 217–261
// (133×44), рамка 1 px `segment-border`; ползунок 231–292 × 221–257 (61×36); второй сегмент
// 295–356 (центр подписи KZT — 325,5). То есть рамка 1 + поле 3 + 61 + зазор 3 + 61 + 3 + 1.
// [уточнить] §12.6: «трек 132×44: padding 4; gap 5; columns 60px 60px» — сумма 4+60+5+60+4
// даёт 133, но ползунок по замеру 61, а не 60, и зазор 3, а не 5 (центры подписей 261,33 и
// 325,5 совпадают с раскладкой 61/3/61 в пределах 0,17 px). PLAN §12.6 требует правки.
import { sizes } from '@tema/ui-tokens';
import type { ComponentProps, KeyboardEvent, ReactNode } from 'react';
import { useRef } from 'react';
import { cx } from '../lib/cx.ts';

export interface SegmentedOption<Value extends string = string> {
  value: Value;
  /** Подпись сегмента (TEXTS.md): «RUB», «KZT». Регистр задаёт стиль (UPPER). */
  label: ReactNode;
  /** Знак валюты перед подписью: «₽», «₸» (глифы шрифта, §12.6). */
  symbol?: ReactNode;
}

export interface SegmentedControlProps<Value extends string = string>
  extends Omit<ComponentProps<'div'>, 'children' | 'onChange' | 'defaultValue'> {
  /** Ровно два сегмента — так на скриншоте и в §12.6 (`columns 60px 60px`). */
  options: readonly [SegmentedOption<Value>, SegmentedOption<Value>];
  value: Value;
  onValueChange?: (value: Value) => void;
  disabled?: boolean;
}

/** Ширина сегмента и зазор (замер 9296, `sizes.segmentedControl`) — для сдвига ползунка. */
const SEGMENT = sizes.segmentedControl.item.width;
const GAP = sizes.segmentedControl.gap;

export function SegmentedControl<Value extends string = string>({
  options,
  value,
  onValueChange,
  disabled = false,
  className,
  ...props
}: SegmentedControlProps<Value>) {
  const buttons = useRef<Array<HTMLButtonElement | null>>([]);
  const selected = Math.max(
    0,
    options.findIndex((option) => option.value === value),
  );

  // Клавиатура radiogroup (WAI-ARIA APG): стрелки двигают выбор и фокус, Tab — в группу
  // и из неё (фокус только на выбранном сегменте — roving tabindex).
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = (index + step + options.length) % options.length;
    const option = options[next];
    if (!option) return;
    buttons.current[next]?.focus();
    onValueChange?.(option.value);
  };

  return (
    <div
      role="radiogroup"
      aria-disabled={disabled || undefined}
      className={cx(
        // Трек: `segment-track` (замер #E6EDF5 вдали от ползунка — токен уже по замеру),
        // рамка `segment-border` #D8DFE8, r 14 (§12.4; замер по скруглению — 14).
        'relative inline-grid h-44 shrink-0 grid-cols-[61px_61px] gap-3 rounded-14 border border-segment-border bg-segment-track p-3',
        className,
      )}
      {...props}
    >
      {/*
       * Ползунок 61×36, r 11 → `r-12` (§12.4). Тень `shadow-segment-thumb` — подбор по профилю
       * (справа от ползунка темнее дорожки на 9 уровней, под ним — на 15, над ним — на 2–3; JSDoc
       * токена), в §12.2 такой нет [уточнить]. Переезд между сегментами — `transform`,
       * `duration-segment` 120 мс, `ease-standard`; при reduced motion — без анимации. Длительности
       * в §12.7 нет — значение по умолчанию (`durations.segment`), [уточнить] по видео.
       */}
      <span
        aria-hidden
        className="pointer-events-none absolute top-3 left-3 h-36 w-61 rounded-12 bg-segment-thumb shadow-segment-thumb transition-transform duration-segment ease-standard motion-reduce:transition-none"
        style={{ transform: `translateX(${selected * (SEGMENT + GAP)}px)` }}
      />
      {options.map((option, index) => {
        const checked = index === selected;
        return (
          // biome-ignore lint/a11y/useSemanticElements: сегмент по APG radiogroup — кнопка с role="radio" и roving tabindex; в нативный input не положить знак валюты и подпись
          <button
            key={option.value}
            ref={(node) => {
              buttons.current[index] = node;
            }}
            type="button"
            role="radio"
            aria-checked={checked}
            tabIndex={checked ? 0 : -1}
            disabled={disabled}
            onClick={() => {
              if (!checked) onValueChange?.(option.value);
            }}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cx(
              'relative flex h-36 min-w-0 items-center justify-center gap-5 rounded-12 pressable',
              checked ? 'text-accent-text' : 'text-text-muted-2',
              // [уточнить] disabled на скриншоте нет (§12.7): подписи `icon-muted`.
              'disabled:text-icon-muted',
            )}
          >
            {option.symbol !== undefined && (
              // Знак валюты — крупнее подписи и центрирован по высоте сегмента, а не по
              // базовой линии: «₽» 240,67–251,33 × 233,67–245 (низ на 1,67 ниже базовой линии
              // «RUB»), «₸» 306–315,33 × 234–245 — `type-currency-symbol` 16/900 (в §12.3 стиля
              // нет, [уточнить]). Зазор до подписи 5.
              <span aria-hidden className="type-currency-symbol">
                {option.symbol}
              </span>
            )}
            {/*
             * `micro` 11/900 UPPER (§12.3 — `type-micro-caps`), трекинга в §12.3 нет. «RUB»
             * 257,67–281,67 (24), у 11/900 в Chrome — 23; «KZT» 322–345 (23) против 22 —
             * трекинг 0,5 только на стенде (компенсация рендера, src/styles.css). Cap «RUB»
             * 235–243,33 — по центру сегмента.
             */}
            <span className="type-micro-caps">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
