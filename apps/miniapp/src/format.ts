import type { Currency, FxDto } from '@tema/contracts';
import { KOPECKS_PER_RUB, kopecksToKzt } from '@tema/domain';

// Цены на экране (PLAN §8.5, скрин 9296): валюта пользователя RUB или KZT, тенге — по курсу из
// bootstrap с наценкой, округлённые до целых. Рубли — целые (§6.2: «на экране — целые рубли»).

const NUMBER = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });

/** Неразрывный пробел: «4 500 ₽» не переносится ни внутри числа, ни перед знаком валюты. */
const NBSP = ' ';

/**
 * Цена из копеек: «4 500 ₽» или «26 730 ₸». Без курса (ещё ни разу не получен, §8.5) —
 * в рублях: переключатель KZT тогда недоступен [уточнить].
 */
export function formatPrice(kopecks: number, currency: Currency, fx: FxDto | null): string {
  if (currency === 'KZT' && fx !== null) {
    return `${NUMBER.format(kopecksToKzt(kopecks, fx.kzt_per_rub))}${NBSP}₸`;
  }
  return `${NUMBER.format(Math.round(kopecks / KOPECKS_PER_RUB))}${NBSP}₽`;
}
