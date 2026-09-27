import type {
  AccessStateName,
  AdminRoleName,
  ContactTypeName,
  ContactWarning,
} from '@tema/contracts';

// Подписи значений перечислений в интерфейсе админки.

export const CONTACT_TYPE_OPTIONS: readonly {
  value: ContactTypeName;
  label: string;
  placeholder: string;
}[] = [
  // Форматы ввода — как их принимает validateContact (@tema/domain contacts.ts).
  { value: 'telegram', label: 'Telegram', placeholder: '@username или https://t.me/username' },
  { value: 'website', label: 'Сайт', placeholder: 'https://example.ru' },
  { value: 'vk', label: 'ВКонтакте', placeholder: 'https://vk.com/name' },
  { value: 'whatsapp', label: 'WhatsApp', placeholder: '+7 999 123-45-67 или https://wa.me/…' },
  { value: 'max', label: 'MAX', placeholder: 'https://max.ru/…' },
  { value: 'other', label: 'Другое', placeholder: 'https://…' },
];

export function contactTypeLabel(type: ContactTypeName): string {
  return CONTACT_TYPE_OPTIONS.find((option) => option.value === type)?.label ?? type;
}

export const PRODUCT_STATUS_LABEL = {
  draft: 'Черновик',
  published: 'Опубликован',
  archived: 'В архиве',
} as const;
export const PRODUCT_STATUS_COLOR = {
  draft: 'default',
  published: 'green',
  archived: 'orange',
} as const;

export const TILE_TARGET_LABEL = {
  category: 'Категория',
  promo: 'Акции',
  suppliers: 'Поставщики',
} as const;

export const ACCESS_STATE_LABEL: Readonly<Record<AccessStateName, string>> = {
  inactive: 'Нет доступа',
  trial: 'Триал',
  paid: 'Оплачен',
  past_due: 'Повторное списание',
};
export const ACCESS_STATE_COLOR: Readonly<Record<AccessStateName, string>> = {
  inactive: 'default',
  trial: 'blue',
  paid: 'green',
  past_due: 'orange',
};

export const ROLE_LABEL: Readonly<Record<AdminRoleName, string>> = {
  admin: 'Администратор',
  moderator: 'Модератор',
};

const WARNING_FIELD: Readonly<Record<ContactWarning['field'], string>> = {
  title: 'в названии',
  description: 'в описании',
  name: 'в имени',
};
const WARNING_KIND: Readonly<Record<ContactWarning['kind'], string>> = {
  username: 'username',
  telegram_link: 'ссылка t.me',
  tg_link: 'ссылка tg://',
  phone: 'телефон',
};

/** «телефон в описании: +7 999…» */
export function contactWarningText(warning: ContactWarning): string {
  return `${WARNING_KIND[warning.kind]} ${WARNING_FIELD[warning.field]}: ${warning.match}`;
}

const dateTimeFormat = new Intl.DateTimeFormat('ru-RU', {
  // §19 п. 40: даты — по Москве.
  timeZone: 'Europe/Moscow',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** ISO → «27.09.2026, 14:05» (МСК). */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTimeFormat.format(date);
}
