import type { I18nProvider } from '@refinedev/core';

// Интерфейс админки — по-русски. antd переводит локаль ru_RU (App.tsx); строки самого Refine
// (кнопки, заголовки страниц, уведомления) — этот словарь. Ключи сверены с @refinedev/core 5 и
// @refinedev/antd 6 (translate("…") в dist). Подстановки — `{{имя}}`, как у Refine.

/** Названия ресурсов: [единственное, множественное] — для уведомлений и заголовков страниц. */
const RESOURCE_TITLES: Readonly<Record<string, readonly [singular: string, plural: string]>> = {
  categories: ['Категория', 'Категории'],
  tiles: ['Плитка', 'Плитки'],
  suppliers: ['Поставщик', 'Поставщики'],
  products: ['Товар', 'Товары'],
  faq: ['Вопрос FAQ', 'FAQ приложения'],
  settings: ['Настройки', 'Настройки'],
  plans: ['Тариф', 'Тарифы'],
  users: ['Пользователь', 'Пользователи'],
  audit: ['Запись журнала', 'Журнал действий'],
};

const COMMON: Readonly<Record<string, string>> = {
  'buttons.create': 'Создать',
  'buttons.save': 'Сохранить',
  'buttons.logout': 'Выйти',
  'buttons.delete': 'Удалить',
  'buttons.edit': 'Изменить',
  'buttons.cancel': 'Отмена',
  'buttons.confirm': 'Точно?',
  'buttons.filter': 'Фильтр',
  'buttons.clear': 'Сбросить',
  'buttons.refresh': 'Обновить',
  'buttons.show': 'Открыть',
  'buttons.undo': 'Отменить',
  'buttons.import': 'Импорт',
  'buttons.clone': 'Копировать',
  'buttons.export': 'Экспорт',
  'buttons.list': 'Список',
  'buttons.notAccessTitle': 'Недостаточно прав',
  'actions.list': 'Список',
  'actions.create': 'Создание',
  'actions.edit': 'Редактирование',
  'actions.show': 'Просмотр',
  'actions.clone': 'Копия',
  'notifications.success': 'Готово',
  'notifications.error': 'Ошибка (HTTP {{statusCode}})',
  'notifications.undoable': 'Отменить можно ещё {{seconds}} с',
  'notifications.createSuccess': 'Создано: {{resource}}',
  'notifications.createError': 'Не удалось создать: {{resource}} (HTTP {{statusCode}})',
  'notifications.editSuccess': 'Сохранено: {{resource}}',
  'notifications.editError': 'Не удалось сохранить: {{resource}} (HTTP {{statusCode}})',
  'notifications.deleteSuccess': 'Удалено: {{resource}}',
  // Без {{resource}}: useDelete Refine 5 подставляет сюда имя ресурса без перевода
  // («category»), в отличие от createError/editError. Причина — в описании уведомления.
  'notifications.deleteError': 'Не удалось удалить (HTTP {{statusCode}})',
  'notifications.importProgress': 'Импорт: {{processed}}/{{total}}',
  warnWhenUnsavedChanges: 'Есть несохранённые изменения. Уйти со страницы?',
  'pages.error.404': 'Такой страницы нет.',
  'pages.error.resource404': 'Раздел «{{resource}}» не найден.',
  'pages.error.info': 'Не хватает обработчика «{{action}}» у раздела «{{resource}}».',
  'pages.error.backHome': 'На главную',
  'autoSave.success': 'Сохранено',
  'autoSave.error': 'Не сохранено',
  'autoSave.loading': 'Сохраняется…',
  'autoSave.idle': 'Ждёт изменений',
  'documentTitle.default': '{BRAND} — админка',
  'documentTitle.suffix': ' | {BRAND} — админка',
  'table.actions': 'Действия',
};

function buildDictionary(): Record<string, string> {
  const dictionary: Record<string, string> = { ...COMMON };
  for (const [resource, [singular, plural]] of Object.entries(RESOURCE_TITLES)) {
    dictionary[`${resource}.${resource}`] = singular;
    dictionary[`${resource}.titles.list`] = plural;
    dictionary[`${resource}.titles.create`] = `${singular}: создание`;
    dictionary[`${resource}.titles.edit`] = `${singular}: редактирование`;
    dictionary[`${resource}.titles.show`] = singular;
  }
  return dictionary;
}

export const RU_DICTIONARY: Readonly<Record<string, string>> = buildDictionary();

function interpolate(template: string, params: unknown): string {
  if (typeof params !== 'object' || params === null) {
    return template;
  }
  const values = params as Record<string, unknown>;
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder, name: string) =>
    name in values ? String(values[name]) : placeholder,
  );
}

/**
 * `translate(key, options?, defaultMessage?)`. Refine зовёт и в форме `translate(key, "Default")`:
 * строковый второй аргумент — это текст по умолчанию.
 */
export function translate(key: string, options?: unknown, defaultMessage?: string): string {
  const template = RU_DICTIONARY[key];
  if (template !== undefined) {
    return interpolate(template, options);
  }
  if (defaultMessage !== undefined) {
    return interpolate(defaultMessage, options);
  }
  return typeof options === 'string' ? options : key;
}

export const i18nProvider: I18nProvider = {
  translate,
  changeLocale: () => Promise.resolve(),
  getLocale: () => 'ru',
};
