// Деньги и валюта (PLAN §6.2, §8.5, §9). Суммы в рублях — целые копейки (bigint в БД,
// number в коде: значения заведомо < 2^53), курсы — number.

/** Копейки в рубле (§9: деньги — в минимальных единицах). */
export const KOPECKS_PER_RUB = 100;

/**
 * Скидка в процентах: `round((1 − price / old_price) · 100)` (§6.2). Сверено с 9318:
 * 999 / 1500 → 33, 200 / 1500 → 87. Считается в целых числах, без ошибок float.
 * `null` — старой цены нет или она не больше цены (скидки нет).
 */
export function discountPercent(price: number, oldPrice: number | null): number | null {
  if (oldPrice === null || !(oldPrice > price) || oldPrice <= 0) return null;
  return Math.round(((oldPrice - price) * 100) / oldPrice);
}

/** Порог цвета бейджа скидки (§19 п. 30): меньше — лаймовый, больше или равно — красный. */
export const DISCOUNT_RED_THRESHOLD_PERCENT = 50;

/** Цвет бейджа «−N%» [9318]: −33% лаймовый, −60…−87% красный (§19 п. 30). */
export function discountTone(percent: number): 'lime' | 'red' {
  return percent >= DISCOUNT_RED_THRESHOLD_PERCENT ? 'red' : 'lime';
}

/** Знаков после запятой у курса в bootstrap: на экране «1 ₽ = 5,94 ₸» [9296] хватает двух. */
const RATE_DECIMALS = 4;

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Курс ₸ за 1 ₽ с наценкой из админки (§8.5): `rate · (1 + markup / 100)`, 4 знака.
 * `markupPercent` — `app_settings.kzt_markup_percent` (13 = +13%, как у конкурента: 5,24 → 5,94).
 */
export function kztPerRubWithMarkup(rate: number, markupPercent: number): number {
  if (!(rate > 0) || !Number.isFinite(rate)) {
    throw new RangeError(`курс должен быть положительным числом, получено ${rate}`);
  }
  if (!(markupPercent >= 0) || !Number.isFinite(markupPercent)) {
    throw new RangeError(`наценка должна быть ≥ 0, получено ${markupPercent}`);
  }
  return roundTo(rate * (1 + markupPercent / 100), RATE_DECIMALS);
}

/**
 * Цена в тенге по курсу ₸ за 1 ₽ (§8.5): «Тенге округляем до целых». Считает фронт по курсу
 * из bootstrap; здесь — одно правило для всех мест.
 */
export function kopecksToKzt(kopecks: number, kztPerRub: number): number {
  return Math.round((kopecks / KOPECKS_PER_RUB) * kztPerRub);
}

/**
 * Курс ЦБ РФ (`XML_daily.asp`) в форме `fx_rates`: ЦБ даёт рубли за `nominal` тенге
 * (`<Nominal>100</Nominal><Value>19,0712</Value>`), а в `fx_rates` хранится ₸ за 1 ₽.
 * `value` — строка ЦБ с запятой или число.
 */
export function kztPerRubFromCbr(value: string | number, nominal: number): number {
  const rubPerNominal = typeof value === 'number' ? value : Number(value.trim().replace(',', '.'));
  if (!(rubPerNominal > 0) || !Number.isFinite(rubPerNominal) || !(nominal > 0)) {
    throw new RangeError(`некорректный курс ЦБ: value=${value}, nominal=${nominal}`);
  }
  // 6 знаков: колонка numeric без масштаба, точности хватает с запасом.
  return roundTo(nominal / rubPerNominal, 6);
}
