// SupplierBlock + SupplierAction (PLAN §12.5 «Товар», «Поставщик», §12.6, §12.7): блок
// «ПОСТАВЩИК» на странице товара — имя поставщика и две кнопки «Контакты поставщика» /
// «Ассортимент поставщика» [9302]. Здесь же SupplierActionsCard — карточка действий на странице
// поставщика: «Контакты поставщика» и «Избранное» [9317].
import { iconStroke, icons } from '@tema/ui-tokens';
import { type LucideIcon, MessageCircle, Store } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { SECTION_SURFACE, SectionCard } from './SectionCard.tsx';

/** Иконка кнопки `icons.supplierAction`: 25 по замеру 9302/9317 (§12.6 — 26) [уточнить]. */
const SUPPLIER_ICON = icons.supplierAction.size;

export interface SupplierActionProps
  extends Omit<ComponentProps<'button'>, 'children' | 'aria-pressed'> {
  /**
   * Иконка Lucide: `MessageCircle`, `Store`, `Heart`. Размер 25 по замеру 9302/9317 (§12.6 — 26)
   * [уточнить].
   */
  icon: LucideIcon;
  /** Подпись: «Контакты поставщика» — переносится на 2 строки по ширине кнопки. */
  children: ReactNode;
  /**
   * Кнопка-переключатель: «Избранное» на странице поставщика [9317] — поставщик в избранном
   * (`aria-pressed`). Нажата [9462] — иконка залита своим цветом (сердце #9AA5AA целиком), фон
   * и рамка кнопки те же. Без пропа — обычная кнопка («Контакты», «Ассортимент»).
   */
  pressed?: boolean;
}

/**
 * Кнопка действия поставщика: 160×67 (§12.5), `gradient-surface-button`, `r-16`, иконка 25
 * `icon-muted` и подпись `button-2l` в 1–2 строки.
 */
export function SupplierAction({
  icon: Icon,
  pressed,
  type = 'button',
  className,
  children,
  ...props
}: SupplierActionProps) {
  return (
    <button
      type={type}
      aria-pressed={pressed}
      className={cx(
        // 160×67 (9302: 31–191 и 199–359 × 477–544; 9317: те же x × 278,67–345,67), рамка 1 px
        // (см. ниже), заливка `gradient-surface-button`
        // (§12.1; замер слева сверху #F8F9FD, справа снизу #F0F4FA), скругление `r-16` (§12.4).
        // Ширина — по колонке (две кнопки через 8 в карточке 358 с полями 15).
        'flex h-67 min-w-0 items-center gap-[9.67px] rounded-16 bg-surface-button bg-origin-border',
        // Рамка `supplier-action-border` — белый α ≈0,7, а не белый (замер 9302/9317: на 9317
        // верх #FDFDFE и левый край #FAFCFD над заливкой #F7F9FB…#F9FAFD), [уточнить].
        'border border-supplier-action-border',
        // Тень `shadow-supplier-action`: под кнопкой на 9302 строка #EFF1F2 на заливке карточки
        // #F4F6F8 (544–550) — мягкая короткая тень, в §12.2 такой нет [уточнить].
        'shadow-supplier-action',
        // Иконка — на 12 от внутреннего края рамки (9302: охват message-circle 45–68 × 499–522,
        // центр 56,5 при кнопке с 31), подпись — через 9,67 от бокса иконки («К» с 80, боковой
        // отступ глифа ≈1,3). Справа поле 4: «Ассортимент» кончается на 353,33 при рамке с 358.
        'pr-4 pl-12 text-left pressable',
        // [уточнить] disabled на скриншотах нет (§12.7): текст `icon-muted`, как иконка.
        'text-text-primary disabled:text-icon-muted',
        className,
      )}
      {...props}
    >
      {/* Иконка `icon-muted` (#9AA5AA — замер точный), штрих 2 (§12.6). [уточнить] Размер 25,
          а не 26 из §12.6 (`icons.supplierAction`): охват message-circle 23 × 23, store 23 × 22
          (у 26 в кадре — 24 × 24 и 24 × 23). [токен] */}
      <Icon
        aria-hidden
        size={SUPPLIER_ICON}
        strokeWidth={iconStroke.width}
        fill={pressed ? 'currentColor' : 'none'}
        className="shrink-0 text-icon-muted"
      />
      {/* `button-2l` (§12.3) — 14,7/900, lh 1: cap 1-й строки 497,33, базовая линия 508, 2-й
          строки ≈522,7 (9302); `overflow-wrap:anywhere` — длинное слово не вылезет за кнопку. */}
      {/* У эталона «Контакты» 80–156,67 (76,67), в Chrome — 74 при той же высоте cap: трекинг 0,3
          только на стенде (компенсация рендера, src/styles.css). `pb` 1,33 поднимает блок строк
          на 0,67 (cap «К» 497,67, как у эталона). */}
      <span className="line-clamp-2 min-w-0 pb-[1.33px] type-button-2l [overflow-wrap:anywhere]">
        {children}
      </span>
    </button>
  );
}

export interface SupplierBlockProps extends Omit<ComponentProps<'section'>, 'children'> {
  /** Текст метки: «Поставщик» (TEXTS.md). */
  label: ReactNode;
  /** Имя поставщика: `title-md`, до 2 строк + … (§12.3). */
  name: ReactNode;
  /** Подписи кнопок: «Контакты поставщика», «Ассортимент поставщика» (TEXTS.md). */
  contactsLabel: ReactNode;
  assortmentLabel: ReactNode;
  onContacts?: () => void;
  onAssortment?: () => void;
}

/** Сетка двух кнопок: колонки по 160, зазор 8, поля 15 от краёв карточки (§12.5). */
const ACTIONS_ROW = 'grid w-full grid-cols-2 gap-8';

export function SupplierBlock({
  label,
  name,
  contactsLabel,
  assortmentLabel,
  onContacts,
  onAssortment,
  className,
  ...props
}: SupplierBlockProps) {
  return (
    <SectionCard label={label} className={className} {...props}>
      <p
        className={cx(
          // Имя — `text-primary` (замер #202A36), до 2 строк + … `type-supplier-block-name`
          // 21/900/22 — замер (в §12.3 `title-md` 20/900: cap «Ж» 15,33 против 14,67, строка шире
          // на 7 % — JSDoc токена), [уточнить]. Cap на 20 ниже метки (чип до 424) — строка
          // с ≈440; снизу запас 2 под выносные («д»): третьей строки нет, его не видно.
          // К концу строки глифы эталона правее на 6 (317,33 против 311,33) — трекинг 0,27 только
          // на стенде (компенсация рендера, src/styles.css).
          'mt-16 line-clamp-2 w-full pb-2 type-supplier-block-name',
          'text-text-primary',
        )}
      >
        {name}
      </p>
      {/* Кнопки на 15 ниже строки имени (строка до 462, кнопки с 477), снизу поле карточки 15
          (кнопки до 544, карточка до 559). */}
      <div className={cx(ACTIONS_ROW, 'mt-13')}>
        <SupplierAction icon={MessageCircle} onClick={onContacts}>
          {contactsLabel}
        </SupplierAction>
        <SupplierAction icon={Store} onClick={onAssortment}>
          {assortmentLabel}
        </SupplierAction>
      </div>
    </SectionCard>
  );
}

export interface SupplierActionsCardProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** Кнопки действий — SupplierAction: «Контакты поставщика», «Избранное» [9317]. */
  children: ReactNode;
}

/**
 * Карточка действий на странице поставщика [9317]: 16–374 × 250,67–360,67 (§12.5), кнопки
 * 160×67 через 8, сверху 28, по бокам и снизу 15. Оформление — как у карточек страницы товара.
 */
export function SupplierActionsCard({ className, children, ...props }: SupplierActionsCardProps) {
  return (
    <div
      // Поля с рамкой `bevel` 1 px: 15 по бокам и снизу, 28 сверху.
      className={cx(ACTIONS_ROW, 'px-14 pt-27 pb-14', SECTION_SURFACE, className)}
      {...props}
    >
      {children}
    </div>
  );
}
