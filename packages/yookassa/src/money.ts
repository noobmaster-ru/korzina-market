// Суммы ЮKassa — строки с двумя знаками («499.00»), у нас — копейки (PLAN §9).

const VALUE = /^(\d+)(?:\.(\d{1,2}))?$/;

/** 49900 → «499.00». */
export function kopecksToValue(kopecks: number): string {
  if (!Number.isSafeInteger(kopecks) || kopecks < 0) {
    throw new RangeError(`сумма в копейках должна быть целым ≥ 0, получено ${kopecks}`);
  }
  const rubles = Math.floor(kopecks / 100);
  return `${rubles}.${String(kopecks % 100).padStart(2, '0')}`;
}

/** «499.00» → 49900; «499.5» → 49950. */
export function valueToKopecks(value: string): number {
  const match = VALUE.exec(value);
  if (match === null) throw new RangeError(`некорректная сумма ЮKassa: ${value}`);
  const kopecks = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(kopecks)) throw new RangeError(`слишком большая сумма: ${value}`);
  return kopecks;
}
