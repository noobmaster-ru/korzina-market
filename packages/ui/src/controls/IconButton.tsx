// IconButton (PLAN §12.6, §12.7): круглая кнопка с иконкой Lucide в шапках экранов —
// «назад», «в избранное», сортировка. Замеры — 9295, 9300, 9301, 9314, 9321 (44) и 9305, 9306 (42).
// Сердце в шапке товара — переключатель (`pressed` → aria-pressed), как FavoriteButton.
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import type { LucideIcon } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

/**
 * 44 — шапки экранов (§12.6); 42 — ScreenHeader C: «Настройки», FAQ.
 * [ждём скрин] IconButton 36 из состава §12.7: на скриншотах его нет, поэтому размера нет.
 */
export type IconButtonSize = 44 | 42;

export interface IconButtonProps
  extends Omit<ComponentProps<'button'>, 'children' | 'aria-label' | 'aria-pressed'> {
  /** Иконка Lucide: `ArrowLeft`, `Heart`, `ArrowUpDown`. Размер, штрих и цвет задаёт `size`. */
  icon: LucideIcon;
  /** Текста у кнопки нет, поэтому подпись для скринридера обязательна. */
  'aria-label': string;
  size?: IconButtonSize;
  /**
   * Переключатель (сердце «в избранное» в ScreenHeader B [9301]): задан — кнопка получает
   * `aria-pressed`, не задан — обычная кнопка («назад», сортировка). Подпись при этом постоянная
   * («В избранное»), состояние передаёт только `aria-pressed` (WAI-ARIA APG «Button», toggle) —
   * как у FavoriteButton.
   *
   * В нажатом состоянии глиф залит `favorite` #FE4F78 (`fill=currentColor`): §12.1 «активное
   * сердце везде» [9321/9322]. [ждём скрин] Активного сердца в шапке товара на скриншотах нет:
   * круг, рамка и тень остаются как у обычной кнопки 44 — минимальное решение на токенах,
   * [уточнить] нужен ли здесь `recipe-favorite-btn-active`, как у FavoriteButton.
   */
  pressed?: boolean;
}

const VARIANTS = {
  // Круг 44 с фаской: рамка 1px белая + линия inset снизу `bevel-line` (§12.1, §12.2),
  // тень `shadow-control`. Заливка — замер 9300: сверху #FFFFFF, снизу #FBFCFD, то есть
  // `surface` → `surface-soft` (Δ1). Цвет иконки — замер 9295/9300/9301/9314: #202A36,
  // это `text-primary`, а не `icon-nav` (#353E4C) из §12.1.
  44: {
    box: 'size-44 bevel shadow-control bg-linear-to-b from-surface to-surface-soft text-text-primary',
    icon: icons.button44,
  },
  // Круг 42 без фаски: на 9305/9306 линии снизу нет, заливка ровная белая, тень та же.
  // Стрелка 21 (в §12.6 «≈20», уточнено замером), цвет #233044 из §12.6 — токен
  // `icon-button-42`, он же `icons.iconButton42.color` (тест сверяет класс с токеном).
  42: {
    box: 'size-42 bg-surface shadow-control text-icon-button-42',
    icon: icons.iconButton42,
  },
} as const satisfies Record<IconButtonSize, { box: string; icon: IconSpec }>;

export function IconButton({
  icon: Icon,
  size = 44,
  pressed,
  type = 'button',
  className,
  ...props
}: IconButtonProps) {
  const variant = VARIANTS[size];
  const spec: IconSpec = variant.icon;
  return (
    <button
      type={type}
      data-size={size}
      aria-pressed={pressed}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-round pressable',
        variant.box,
        // [уточнить] disabled на скриншотах нет (§12.7): иконка приглушается `icon-muted`,
        // нажатие не срабатывает (pressable пропускает :disabled).
        'disabled:text-icon-muted',
        // Нажатый переключатель: глиф `favorite` (заливка — `fill` ниже).
        'aria-pressed:text-favorite',
        className,
      )}
      {...props}
    >
      <Icon
        aria-hidden
        size={spec.size}
        strokeWidth={spec.strokeWidth ?? iconStroke.width}
        fill={pressed ? 'currentColor' : 'none'}
      />
    </button>
  );
}
