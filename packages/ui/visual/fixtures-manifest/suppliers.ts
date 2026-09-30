// Фикстуры группы «suppliers» (этап 2.2). Формат и правила — visual/fixtures.manifest.ts.
//
// Аватары строк списка поставщиков (SupplierList, SupplierAvatar square): фото 68,33×68,33 (205 device
// px) без светлой рамки 1 px — рамку рисует компонент. Замеры `measure col 60` / `row 45` по
// рамке #F8F8F9: фото с x 26 (рамка 25–26), верх фото — ниже рамки. Первая строка 9314 и
// портретный аватар 9317 — в базовом списке (`supplier-avatar-square`, `supplier-avatar-portrait`).
import type { FixtureEntry } from '../fixtures.manifest.ts';

/** Фото аватара в строке списка: 68,33 × 68,33 CSS px с x 26. */
const SQUARE = { x: 26, width: 68.33, height: 68.33 };

export const fixtures: FixtureEntry[] = [
  // 9462: портрет MARELLA на странице поставщика шире, чем у ISMAT (9317): фото 33,67–88,33 ×
  // 95,33–162,67 (рамка #F8F8F9 снаружи) — пропорции 54,67 / 67,33.
  {
    name: 'supplier-avatar-9462',
    ref: '9462',
    rect: { x: 33.67, y: 95.33, width: 54.67, height: 67.33 },
    notes: 'Портрет MARELLA КБ 2Г-11 на странице поставщика без рамки 1 px',
  },
  // 9314: рамки аватаров 320,33 / 416,33 / 512,33 (шаг 97, дальше 96 — строка 1 выше из-за
  // описания в 2 строки), фото на 1 px ниже.
  {
    name: 'supplier-avatar-9314-2',
    ref: '9314',
    rect: { ...SQUARE, y: 321.33 },
    notes: 'MAZARINI К/Б, 2-я строка списка поставщиков',
  },
  {
    name: 'supplier-avatar-9314-3',
    ref: '9314',
    rect: { ...SQUARE, y: 417.33 },
    notes: 'MARELLA КБ 2Г-11, 3-я строка (почти белое фото)',
  },
  {
    name: 'supplier-avatar-9314-4',
    ref: '9314',
    rect: { ...SQUARE, y: 513.33 },
    notes: 'Salimjon, 4-я строка',
  },
  // 9316 (прокручено): фото с 11,67 / 107,67 / 203,67 / 299,67 / 395,67 / 491,67 (шаг 96).
  // 7-я строка — плейсхолдер `store`, фикстура не нужна.
  {
    name: 'supplier-avatar-9316-1',
    ref: '9316',
    rect: { ...SQUARE, y: 11.67 },
    notes: 'VIBESHOP',
  },
  {
    name: 'supplier-avatar-9316-2',
    ref: '9316',
    rect: { ...SQUARE, y: 107.67 },
    notes: 'Somoniyon',
  },
  {
    name: 'supplier-avatar-9316-3',
    ref: '9316',
    rect: { ...SQUARE, y: 203.67 },
    notes: '1000 мелочей!',
  },
  {
    name: 'supplier-avatar-9316-4',
    ref: '9316',
    rect: { ...SQUARE, y: 299.67 },
    notes: 'MARS',
  },
  {
    name: 'supplier-avatar-9316-5',
    ref: '9316',
    rect: { ...SQUARE, y: 395.67 },
    notes: 'Модный Путь',
  },
  {
    name: 'supplier-avatar-9316-6',
    ref: '9316',
    rect: { ...SQUARE, y: 491.67 },
    notes: 'Твой Стиль',
  },
  // 9322 (избранное): те же поставщики, что в строках 1–2 списка 9314, рамки 167 / 264.
  {
    name: 'supplier-avatar-9322-1',
    ref: '9322',
    rect: { ...SQUARE, y: 168 },
    notes: 'К Б 2А-34 Женская одежда ISMAT, избранное',
  },
  {
    name: 'supplier-avatar-9322-2',
    ref: '9322',
    rect: { ...SQUARE, y: 265 },
    notes: 'MAZARINI К/Б, избранное',
  },
];
