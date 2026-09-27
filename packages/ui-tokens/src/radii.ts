// Радиусы (PLAN §12.4). Имя токена = значение в px (`r-22` → 22px, утилита `rounded-22`);
// замер — в `measured` (точность радиусов ≈±0,5, §12.0). Точные значения вне шкалы —
// именованные константы `exactRadii` (утилиты `rounded-<имя>`), §12.0 «Значения вне шкалы».

export interface RadiusToken {
  /** px. */
  readonly value: number;
  /** Замер по скриншотам, px; нет — замера в PLAN нет. */
  readonly measured?: string;
  readonly where: string;
}

export const radii = {
  12: { value: 12, measured: '11', where: 'элемент сегмента' },
  14: { value: 14, where: 'трек сегмента, иконбокс 38' },
  16: {
    value: 16,
    where:
      'плитка, миниатюра, фото карточки, иконбокс 42, кнопки поставщика; фото карусели и CTA [9326]',
  },
  20: {
    value: 20,
    measured: '19,3–20',
    where: 'поиск, табы, строка контакта, аватар (ProfileCard), карточки FAQ (≈20,5)',
  },
  22: {
    value: 22,
    measured: '21,3–21,8',
    where: 'поиск в хедере, InfoCard, карточка цены, галерея, SubscribeCard [9326]',
  },
  24: {
    value: 24,
    where:
      'карточки профиля, описания, поставщика; шапка страницы поставщика [9317]; HotOffersCard [9326]',
  },
  26: {
    value: 26,
    measured: '26–26,5',
    where: 'SubscriptionCard [9305], FilterCard и карточка-список поставщиков [9314]',
  },
  30: { value: 30, measured: '29,4', where: 'низ синего хедера' },
  32: { value: 32, measured: '31–32', where: 'карточка-список подкатегорий, верх шторки' },
} as const satisfies Record<number, RadiusToken>;

export type RadiusScale = keyof typeof radii;

/** Пилюля: BackPill, чип «Оплачен», «Отменить подписку», бейджи скидки. */
export const radiusPill = '9999px';
/** Круг (50%). */
export const radiusRound = '50%';

/**
 * Точные значения, которые не ложатся на шкалу: вторая партия (§12.4) и ритм экранов (§12.5).
 * px.
 */
export const exactRadii = {
  /** Карточки FAQ ≈20,5 → берём `r-20` (§12.4). */
  'faq-card': 20,
  /** Чипы шторки категорий ≈19 [9315]. */
  'choice-chip': 19,
  /** «Фильтры» 125×48 ≈17 [9314]. */
  'button-primary': 17,
  /** NoteCard ≈17 [9305]. */
  'note-card': 17,
  /** Аватар поставщика в списке ≈12 [9314]; второй замер дал ≈15 [уточнить]. */
  'supplier-avatar': 12,
  /** Неактивная плашка 320×58 [9327]. */
  plaque: 15,
  /** Низ закреплённой синей полосы на прокрученной главной ≈23 [9325]. */
  'hero-collapsed': 23,
} as const satisfies Record<string, number>;

export type ExactRadius = keyof typeof exactRadii;
