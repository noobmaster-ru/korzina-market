// SettingsList / SettingsRow (PLAN §12.5 «Профиль», §12.6, §12.7): карточка-список переходов
// на экране «Профиль» [9296] — «Настройки» и «FAQ»: иконбокс 42 с иконкой, заголовок,
// подзаголовок и шеврон. Строка — кнопка: переход делает приложение (`onClick`).
// Замеры 9296: карточка 16–374 × 317–463, строки 318–390 и 391–462, разделитель 390–391.
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface SettingsListProps extends ComponentProps<'div'> {
  /** Строки SettingsRow. */
  children: ReactNode;
}

export function SettingsList({ className, children, ...props }: SettingsListProps) {
  return (
    <div
      className={cx(
        // Замер 9296: 16–374 × 317–463 (h 146 — 1 + 72 + 72 + 1), r 24 (§12.4, по скруглению
        // углов — 24). Рамка 1 px белая (317–318, 462–463, 16–17, 373–374), заливка
        // `surface-soft` #FCFDFD (замер #FCFDFD, у верха #FBFCFD), тень `shadow-card` —
        // профиль тени под карточкой совпал с токеном (463,5 #DEE4EC, +10 #E3E8EE, +20 #E7EBF2).
        // Строки — сверху вниз, разделитель `divider` 1 px между ними (390–391, #EAECEF).
        'flex min-w-0 flex-col overflow-hidden rounded-24 border border-white bg-surface-soft shadow-card',
        '[&>*+*]:border-t [&>*+*]:border-divider',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}

export interface SettingsRowProps extends Omit<ComponentProps<'button'>, 'children' | 'title'> {
  /** Иконка Lucide в иконбоксе: `Settings`, `CircleHelp`. */
  icon: LucideIcon;
  /** Заголовок (TEXTS.md): «Настройки», «FAQ». */
  title: ReactNode;
  /** Подзаголовок: «Подписка и управление доступом», «Ответы на частые вопросы». */
  subtitle?: ReactNode;
}

export function SettingsRow({
  icon: Icon,
  title,
  subtitle,
  type = 'button',
  className,
  ...props
}: SettingsRowProps) {
  const iconSpec: IconSpec = icons.iconbox;
  const chevron: IconSpec = icons.chevron;
  return (
    <button
      type={type}
      className={cx(
        // Строка 72 (§12.6 «строки по 73» — вместе с разделителем 1): у второй строки
        // разделитель входит в её 72, поэтому её содержимое на 0,5 выше центра — так же на
        // эталоне (иконбокс 405,67–447,67 в строке 391–462). Поля: слева 14 (иконбокс с 31),
        // справа 14 (шеврон 20 кончается на 358,67).
        'flex h-72 w-full min-w-0 items-center pr-14 pl-14 text-left pressable',
        // [уточнить] disabled на скриншоте нет (§12.7): заголовок и иконка приглушены.
        'disabled:opacity-50',
        className,
      )}
      {...props}
    >
      {/*
       * Иконбокс 42 (§12.6), `iconbox` #E5F0FD (замер точно), r 16 (§12.4). Иконка 22
       * `accent` (§12.6): охват `settings` 18,67 × 20,67, `circle-help` 20,67 — по центру бокса.
       */}
      <span className="flex size-42 shrink-0 items-center justify-center rounded-16 bg-iconbox text-accent">
        <Icon
          aria-hidden
          size={iconSpec.size}
          strokeWidth={iconSpec.strokeWidth ?? iconStroke.width}
        />
      </span>
      {/*
       * Тексты с x 86 (иконбокс 73 + 13; глифы «Н», «П» с 87–87,33). Блок центрирован
       * по cap и базовой линии: cap заголовка 338,67, базовая линия 350, cap подзаголовка 361 —
       * `gap` 11 между базовой линией и cap (`trim-cap`; `py-5 -my-5` возвращает место
       * выносным элементам при `truncate`, margin у flex-элементов не схлопываются).
       */}
      <span className="ml-13 flex min-w-0 flex-1 flex-col gap-11">
        {/*
         * `row-title` 16/900 (§12.3): «Настройки» 87,33–178,67 (91,33), у 16/900 в Chrome —
         * 89,67 — трекинг 0,2 только на стенде (компенсация рендера, src/styles.css).
         */}
        <span className="-my-5 truncate py-5 text-text-strong type-row-title trim-cap">
          {title}
        </span>
        {subtitle !== undefined && subtitle !== null && (
          // `row-subtitle` 13/700 `text-muted` (§12.3): ширина совпала без трекинга.
          <span className="-my-5 truncate py-5 text-text-muted type-row-subtitle trim-cap">
            {subtitle}
          </span>
        )}
      </span>
      {/*
       * Шеврон `chevron-right` 20 (§12.6) цвета `icon-chevron` #98A3AF (замер точно):
       * глиф 345–352 × 348,33–360,67, центр по высоте строки.
       */}
      <ChevronRight
        aria-hidden
        size={chevron.size}
        strokeWidth={chevron.strokeWidth ?? iconStroke.width}
        className="ml-12 shrink-0 text-icon-chevron"
      />
    </button>
  );
}
