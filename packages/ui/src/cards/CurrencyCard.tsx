// CurrencyCard (PLAN §12.5 «Профиль», §12.7): выбор валюты цен каталога на экране «Профиль»
// [9296] — иконбокс с монетами, «Валюта товаров» / «Цены каталога», SegmentedControl RUB / KZT
// справа и строка курса «1 ₽ = 5,94 ₸» внизу. Курс и тексты — пропсами (TEXTS.md, §8.5).
// Замеры 9296: карточка 16–374 × 204–297, иконбокс 30–68 × 220–258, трек 227–360 × 217–261.
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { Coins } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { useId } from 'react';
import { SegmentedControl, type SegmentedOption } from '../controls/SegmentedControl.tsx';
import { cx } from '../lib/cx.ts';

export interface CurrencyCardProps<Value extends string = string>
  extends Omit<ComponentProps<'section'>, 'children' | 'title'> {
  /** Заголовок (TEXTS.md): «Валюта товаров». Он же — имя группы сегментов. */
  title: ReactNode;
  /** Подзаголовок: «Цены каталога». */
  caption: ReactNode;
  /** Строка курса: «1 ₽ = 5,94 ₸» (TEXTS.md: «1 ₽ = {RATE} ₸»). */
  rate: ReactNode;
  /** Сегменты: RUB и KZT со знаками ₽ и ₸. */
  options: readonly [SegmentedOption<Value>, SegmentedOption<Value>];
  value: Value;
  onValueChange?: (value: Value) => void;
  disabled?: boolean;
}

/** `coins` в иконбоксе 38. */
const COINS: IconSpec = icons.currencyIconbox;

export function CurrencyCard<Value extends string = string>({
  title,
  caption,
  rate,
  options,
  value,
  onValueChange,
  disabled,
  className,
  ...props
}: CurrencyCardProps<Value>) {
  const titleId = useId();
  return (
    <section
      className={cx(
        // Замер 9296: 16–374 × 204–297 — h 93 [уточнить] (в §12.5 — 204–296: нижняя белая рамка
        // лежит на 296–297). Рамка и фаска как у ProfileCard: рамка 1 px белая + строка белого
        // под верхней (204–206 белое), заливка `gradient-surface-tint`, тень `shadow-card`.
        // Радиус по скруглению углов ≈21 (у ProfileCard и SettingsList — 24): ближайший токен —
        // `r-22` (§12.4: 21,3–21,8) [уточнить] — в §12.4 карточка валюты отнесена к `r-24`.
        // Сверка 21 и 22 не различает (p95 0,67 / 0,67, в допуске 99,4 / 99,9 % у обоих) —
        // остаётся шкала §12.4, своего токена у радиуса нет.
        // Поля: сверху 13 (трек с 217), слева и справа 14 (иконбокс с 30, трек до 360).
        'flex min-w-0 flex-col rounded-22 border border-white bg-surface-tint pt-12 pr-13 pb-16 pl-13 shadow-card inset-shadow-card-highlight',
        className,
      )}
      {...props}
    >
      <div className="flex h-44 min-w-0 items-center">
        {/*
         * Иконбокс 38 (§12.4: `r-14` — иконбокс 38) цвета `iconbox`, иконка `coins`
         * `icons.currencyIconbox` по центру: охват глифа 18,67 × 18,67 — size 20, а не 22 из
         * §12.6 [уточнить]: бокс здесь 38, а не 42, как в SettingsList.
         */}
        <span className="flex size-38 shrink-0 items-center justify-center rounded-14 bg-iconbox text-accent">
          <Coins
            aria-hidden
            size={COINS.size}
            strokeWidth={COINS.strokeWidth ?? iconStroke.width}
          />
        </span>
        {/*
         * Тексты с x 78 (глиф «В» с 79): иконбокс 68 + 10. По высоте блок центрирован по
         * cap/базовой линии: cap «Валюта» 225,67, базовая линия 235,67; cap «Цены» 244,33 —
         * `gap` 8,67 между базовой линией и cap (`trim-cap`). `truncate` режет по padding-box,
         * а `trim-cap` сжимает строку до cap-height: `py-5 -my-5` возвращает место выносным
         * элементам, не сдвигая раскладку (margin у flex-элементов не схлопываются).
         */}
        <div className="ml-10 flex min-w-0 flex-1 flex-col gap-[8.67px]">
          {/*
           * `card-title-sm` 14/900 (§12.3): «Валюта товаров» 79–199,33 (120,33), у 14/900
           * в Chrome — 118 — трекинг 0,18 только на стенде (компенсация рендера, src/styles.css).
           */}
          <h2
            id={titleId}
            className="-my-5 truncate py-5 text-text-strong type-card-title-sm trim-cap"
          >
            {title}
          </h2>
          {/* `caption-sm` 12/700 `text-muted` (§12.3) — ширина совпала без трекинга. */}
          <p className="-my-5 truncate py-5 text-text-muted type-caption-sm trim-cap">{caption}</p>
        </div>
        <SegmentedControl
          aria-labelledby={titleId}
          options={options}
          value={value}
          onValueChange={onValueChange}
          disabled={disabled}
          className="ml-10"
        />
      </div>
      {/*
       * Курс: `rate` 10.5/800 (§12.3), цвет `rate-fg` — замер #768394 (в §12.1 — «курс `#768394`»
       * при токене `text-muted` #7D8997), [уточнить]. «1» 33,67–37,67 × 272,67–280:
       * cap через 11,67 после низа трека (261), от базовой линии до низа карточки 17; x 33 —
       * на 3 правее иконбокса.
       */}
      <div className="mt-[11.67px] ml-3 text-rate-fg type-rate trim-cap">{rate}</div>
    </section>
  );
}
