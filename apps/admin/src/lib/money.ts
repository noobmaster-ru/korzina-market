// Деньги (§9, @tema/contracts kopecksSchema): в API и БД — целые копейки, в форме — рубли.
// Поле формы хранит копейки (как уходит в API), показывает рубли: Form.Item с
// `getValueProps` / `normalize` из `rubInputProps` ниже.

/** Копейки → рубли для поля ввода. `null`/`undefined` — пустое поле. */
export function kopecksToRub(kopecks: number | null | undefined): number | null {
  return kopecks === null || kopecks === undefined ? null : kopecks / 100;
}

/**
 * Рубли из поля ввода → целые копейки. Округление снимает двоичную погрешность:
 * 0.29 * 100 = 28.999999999999996 → 29. Пустое поле → `null`.
 */
export function rubToKopecks(rub: number | string | null | undefined): number | null {
  if (rub === null || rub === undefined || rub === '') {
    return null;
  }
  const value = typeof rub === 'number' ? rub : Number(String(rub).replace(',', '.'));
  return Number.isFinite(value) ? Math.round(value * 100) : null;
}

const rubFormat = new Intl.NumberFormat('ru-RU', {
  style: 'currency',
  currency: 'RUB',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});

/** «499 ₽», «1 499,90 ₽» — для таблиц. */
export function formatRub(kopecks: number | null | undefined): string {
  return kopecks === null || kopecks === undefined ? '—' : rubFormat.format(kopecks / 100);
}

/** Пропсы Form.Item: значение поля в копейках, в InputNumber — рубли. */
export const rubInputProps = {
  getValueProps: (kopecks: number | null | undefined) => ({ value: kopecksToRub(kopecks) }),
  normalize: (rub: number | string | null | undefined) => rubToKopecks(rub),
};
