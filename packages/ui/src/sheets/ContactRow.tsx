// ContactRow + SupplierContactsSheet (PLAN §12.1, §12.5, §12.7): строка контакта поставщика
// и шторка «Контакты поставщика» [9303]. Нажатие на строку — `onOpenContact(type, value)`:
// приложение открывает контакт через модуль platform (`openContact`, этап 3.4).
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { MessageCircle } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { EmptyState } from '../misc/EmptyState.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

/**
 * Тип контакта — как в API (§19 п. 37). На скриншотах есть только Telegram [9303]; остальные
 * строки выглядят так же: подпись — тип, иконка `message-circle` — [ждём скрин] (этап 6
 * «Контакты не из Telegram»).
 */
export type ContactType = 'telegram' | 'website' | 'vk' | 'whatsapp' | 'max' | 'other';

export interface ContactRowProps
  extends Omit<ComponentProps<'button'>, 'children' | 'type' | 'value'> {
  /** Тип контакта: уходит в `onOpenContact`. */
  contactType: ContactType;
  /** Подпись типа (TEXTS.md «Тип контакта»): «telegram». */
  label: ReactNode;
  /** Значение контакта как у поставщика: `https://t.me/…`. */
  value: string;
  onOpenContact?: (type: ContactType, value: string) => void;
}

export function ContactRow({
  contactType,
  label,
  value,
  onOpenContact,
  onClick,
  className,
  ...props
}: ContactRowProps) {
  const spec: IconSpec = icons.contactRow;
  return (
    <button
      type="button"
      data-contact-type={contactType}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onOpenContact?.(contactType, value);
      }}
      className={cx(
        // 352×72 (§12.5): 9303 — 19–371 × 560–632 с рамкой, r-20 (§12.4). `recipe-contact-row`:
        // фон `gradient-contact-row` (§12.1, замер #F5F7FD у верха и #F1F5FA у низа), рамка 1 px
        // по сторонам разная, как от света снизу справа, светлая строка под рамкой сверху
        // и тень `shadow-card` — рамки, строки и тени в §12.1 нет (JSDoc рецепта), [уточнить].
        'group flex h-72 w-full min-w-0 items-center rounded-20 text-left pressable',
        'recipe-contact-row',
        // Иконка: глиф 33,33–58,67 × 583,33–608,67 — бокс 28 с x 32,17 (поле 13,17 от внешнего
        // края, внутри рамки — 12,17; §12.5 «иконка через 14»). Текст с x 75,67 — зазор 15,5
        // от бокса (§12.5 «текст через 56,7» — от внешнего края строки).
        'gap-[15.5px] pr-16 pl-[11.83px]',
        className,
      )}
      {...props}
    >
      {/* `message-circle` 28 (§12.6), штрих 2, `icon-muted` (замер #9AA5AA точно). */}
      <MessageCircle
        aria-hidden
        className="shrink-0 text-icon-muted"
        size={spec.size}
        strokeWidth={spec.strokeWidth ?? iconStroke.width}
      />
      <span className="flex min-w-0 flex-col">
        {/* «telegram»: глифы 75,67–153,67 (78), базовая линия 589, `text-primary` (#202A36).
            `type-contact-title` 17,5/900 (в §12.3 18/900 — JSDoc токена), [уточнить]. */}
        {/* [уточнить] disabled на скриншотах нет (§12.7): тип и значение приглушаются
            `icon-muted`, как у IconButton; нажатие не срабатывает (pressable пропускает
            :disabled). */}
        <span className="truncate type-contact-title text-text-primary group-disabled:text-icon-muted">
          {label}
        </span>
        {/* URL: глифы 76,33–269,33 (192,67), базовая линия 615 — на 26 ниже, `text-subtle`
            (#8A949B точно), 1 строка + … (§12.3). `type-contact-value` 16/800 (§12.3); 16,5/900 —
            только на стенде (компенсация рендера, src/styles.css), JSDoc токена [уточнить]. */}
        <span className="mt-[6.33px] truncate type-contact-value text-text-subtle group-disabled:text-icon-muted">
          {value}
        </span>
      </span>
    </button>
  );
}

export interface SupplierContact {
  type: ContactType;
  /** Подпись типа: «telegram». */
  label: ReactNode;
  value: string;
}

export interface SupplierContactsSheetProps
  extends Omit<BottomSheetProps, 'children' | 'subtitle' | 'subtitleVariant'> {
  /** Имя поставщика — подзаголовок шторки (TEXTS.md). */
  supplierName: ReactNode;
  contacts: readonly SupplierContact[];
  onOpenContact?: (type: ContactType, value: string) => void;
  /**
   * Текст вместо списка: контакты не загрузились или их нет. Скриншота нет — заглушка
   * приложения (TEXTS.md), строка — как пустое «Избранное» [9295] [уточнить].
   */
  stateText?: ReactNode;
}

export function SupplierContactsSheet({
  supplierName,
  contacts,
  onOpenContact,
  stateText,
  ...props
}: SupplierContactsSheetProps) {
  if (stateText !== undefined && stateText !== null && stateText !== false) {
    return (
      <BottomSheet {...props} subtitle={supplierName} subtitleVariant="body">
        {/* Высота строки контакта (72) и тот же низ 86,67: шторка того же размера, что с одним
            контактом. */}
        <EmptyState className="mb-[86.67px] flex h-72 items-center justify-center">
          {stateText}
        </EmptyState>
      </BottomSheet>
    );
  }
  return (
    <BottomSheet {...props} subtitle={supplierName} subtitleVariant="body">
      {/* Низ: от строки (низ 632) до края вьюпорта — 86,67 (§12.5 «87,7 до края» — от 631).
          У шторки сортировки — 63,33, поэтому отступ задаёт содержимое — [уточнить].
          [уточнить] Зазор между строками: на скриншоте один контакт, берём 10.
          role="list": у `ul` без маркеров (preflight Tailwind) WebKit снимает роль списка для
          VoiceOver — в Telegram на iOS это WKWebView. */}
      {/* biome-ignore lint/a11y/noRedundantRoles: WebKit без role не объявляет список без маркеров */}
      <ul role="list" className="flex flex-col gap-10 pb-[86.67px]">
        {contacts.map((contact) => (
          <li key={`${contact.type}:${contact.value}`}>
            <ContactRow
              contactType={contact.type}
              label={contact.label}
              value={contact.value}
              onOpenContact={onOpenContact}
            />
          </li>
        ))}
      </ul>
    </BottomSheet>
  );
}
