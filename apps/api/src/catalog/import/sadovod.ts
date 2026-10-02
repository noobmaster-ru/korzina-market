import {
  type ContactType,
  findContactsInText,
  normalizeCatalogName,
  validateContact,
} from '@tema/domain';
import { SADOVOD_KINDS } from './sadovod-categories.ts';
import type { XlsxCell, XlsxSheet } from './xlsx.ts';

// Импорт каталога Садовода (PLAN §9 «Задел под импорт»; решения заказчика 30.09.2026): книга
// «поставщики_садовод.xlsx» — лист «каналы» (поставщик: канал, Telegram, место на рынке, вид
// товаров, «проверен перекрёстно») и лист «поставщики» (пост канала: текст, цена, до трёх фото).
// Здесь только разбор и правила — без БД и файлов, результат — план импорта и отчёт о
// пропущенном; записывает план load.ts через CatalogWriter.
//
// Правила:
// - поставщики — только «проверен перекрёстно = да»; вид товаров → категория по таблице
//   sadovod-categories.ts (нет в таблице или исключён по закону — поставщик в отчёт);
// - контакт — только Telegram (телефоны и адреса каналов не импортируем: экран контактов не
//   из Telegram ждёт скрина, этап 6);
// - строка без цены пропускается; несколько цен («10 мл 1800 Р / 20 мл 3000 Р», «оптом от 5000,
//   шок цена 1000») — берём наименьшую; цена вне 50–200 000 ₽ — пропуск (мусор разбора);
// - строки текста с контактами (@username, t.me/…, телефоны) удаляются из названия и описания:
//   товар виден без подписки, и контакт поставщика ушёл бы мимо paywall [решение 5, §6.2 п. 4];
// - соседние строки одного поставщика с тем же текстом и ценой и номерами фото через 1–3 —
//   один альбом, разрезанный разбором по три фото: один товар со всеми фото. Номера фото —
//   id сообщений канала: фото товара — по возрастанию, как в альбоме (обложка — первое);
// - товар — `sadovod:<канал>:<первое фото альбома>`, поставщик — `sadovod:<канал>`: по ним
//   повторный запуск находит уже загруженное.

export const SADOVOD_SOURCE = 'sadovod';
export const PRICE_MIN_RUB = 50;
export const PRICE_MAX_RUB = 200_000;
/** Больше фото у товара не берём: галерее хватает, альбомы Telegram — до 10. */
export const MAX_PRODUCT_PHOTOS = 10;
/** Название из первой строки описания — не длиннее (в карточке две строки). */
const DERIVED_TITLE_MAX = 120;
const TITLE_MAX = 300;
const DESCRIPTION_MAX = 10_000;
/** Разрыв номеров фото, при котором соседние строки — один альбом. */
const ALBUM_GAP = 3;

export interface ImportProduct {
  readonly externalRef: string;
  readonly title: string;
  readonly description: string | null;
  readonly priceKopecks: number;
  /** Пути к фото относительно каталога импорта, в порядке альбома. */
  readonly photos: readonly string[];
  /** Строки листа «поставщики» (как в Excel, с 2) — для отчёта. */
  readonly rows: readonly number[];
}

export interface ImportSupplier {
  readonly externalRef: string;
  readonly name: string;
  readonly description: string | null;
  /** Как в книге (`@username`); ссылку `https://t.me/…` делает CatalogWriter. */
  readonly telegram: string;
  /** Новый пакет партии: опубликованные контакты всех поддерживаемых соцсетей. */
  readonly contacts?: readonly { readonly type: ContactType; readonly value: string }[];
  /** Ключ готового аватара из манифеста images/. */
  readonly avatar?: string;
  readonly category: { readonly root: string; readonly sub: string };
  readonly products: readonly ImportProduct[];
}

export type SkipReason =
  | 'no_price'
  | 'price_out_of_range'
  | 'no_title'
  | 'no_photos'
  | 'unsafe_photo_path'
  | 'unknown_supplier'
  | 'duplicate_post';

export const SKIP_REASONS: Readonly<Record<SkipReason, string>> = {
  no_price: 'нет цены',
  price_out_of_range: `цена вне ${PRICE_MIN_RUB}–${PRICE_MAX_RUB} ₽`,
  no_title: 'нет ни названия, ни описания',
  no_photos: 'нет фото',
  unsafe_photo_path: 'путь к фото вне supply_photos/',
  unknown_supplier: 'поставщика нет в листе «каналы»',
  duplicate_post: 'пост уже есть (то же первое фото)',
};

export interface SkippedRow {
  readonly row: number;
  readonly supplier: string;
  readonly reason: SkipReason;
}

export interface ExcludedSupplier {
  readonly name: string;
  readonly reason: string;
  /** Строк этого поставщика в листе «поставщики». */
  readonly rows: number;
}

export interface ImportPlan {
  readonly source: string;
  readonly suppliers: readonly ImportSupplier[];
  readonly excluded: readonly ExcludedSupplier[];
  readonly skipped: readonly SkippedRow[];
  readonly stats: {
    /** Строк с товарами в листе «поставщики». */
    readonly rows: number;
    /** Строк, склеенных с соседней (разрезанный альбом). */
    readonly mergedRows: number;
    /** Товаров, где из нескольких цен взята наименьшая. */
    readonly multiPrice: number;
    /** Строк текста, удалённых из-за контактов. */
    readonly contactLinesRemoved: number;
  };
}

export class ImportFormatError extends Error {
  override readonly name = 'ImportFormatError';
}

const CHANNELS_SHEET = 'каналы';
const POSTS_SHEET = 'поставщики';

const CHANNEL_COLUMNS = {
  name: 'поставщик',
  channel: 'канал',
  telegram: 'контакт telegram',
  address: 'адрес на садоводе',
  kind: 'товары',
  checked: 'проверен перекрёстно',
} as const;

const POST_COLUMNS = {
  supplier: 'имя поставщика',
  title: 'название товара',
  price: 'цена',
  description: 'описание товара',
  photos: 'фотография товара (путь)',
} as const;

const cellText = (cell: XlsxCell | undefined): string =>
  cell === null || cell === undefined ? '' : normalizeCatalogName(String(cell));

/** Номера колонок по заголовкам первой строки (без учёта регистра); нет колонки — ошибка. */
function columnsOf<K extends string>(
  sheet: XlsxSheet,
  sheetName: string,
  wanted: Readonly<Record<K, string>>,
): Record<K, number> {
  const header = (sheet[0] ?? []).map((cell) => cellText(cell).toLowerCase());
  const result = {} as Record<K, number>;
  const missing: string[] = [];
  for (const [key, title] of Object.entries(wanted) as [K, string][]) {
    const index = header.indexOf(title);
    if (index === -1) missing.push(title);
    result[key] = index;
  }
  if (missing.length > 0) {
    throw new ImportFormatError(`лист «${sheetName}»: нет колонок ${missing.join(', ')}`);
  }
  return result;
}

function sheetOf(sheets: ReadonlyMap<string, XlsxSheet>, name: string): XlsxSheet {
  for (const [sheetName, sheet] of sheets) {
    if (sheetName.trim().toLowerCase() === name) return sheet;
  }
  throw new ImportFormatError(`нет листа «${name}»`);
}

/** «https://t.me/duhi_sadovod» → «duhi_sadovod». */
function channelSlug(value: string): string | null {
  const match = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\/([A-Za-z0-9_]{3,64})\/?$/.exec(
    value.trim(),
  );
  return match?.[1]?.toLowerCase() ?? null;
}

/** Все цены ячейки в рублях: число или строка «1000; 900» (пробелы внутри числа — разряды). */
export function parsePrices(cell: XlsxCell | undefined): number[] {
  if (typeof cell === 'number') return Number.isInteger(cell) && cell > 0 ? [cell] : [];
  if (typeof cell !== 'string') return [];
  return cell
    .split(';')
    .map((part) => part.replace(/[\s ]/g, ''))
    .filter((part) => /^\d{1,9}$/.test(part))
    .map(Number)
    .filter((price) => price > 0);
}

/** Текст без строк с контактами; сколько строк убрано. */
export function withoutContacts(value: string): { text: string; removed: number } {
  let removed = 0;
  const lines = value
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => {
      if (findContactsInText(line).length === 0) return true;
      removed += 1;
      return false;
    })
    .map((line) => line.trimEnd());
  const text = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text, removed };
}

function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

/** Путь из книги: только внутри supply_photos/, без «..» и абсолютных путей. */
function safePhotoPath(path: string): boolean {
  if (!path.startsWith('supply_photos/') || path.includes('\\')) return false;
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

/** Номер сообщения из имени файла «28578.jpg»; не число — `null`. */
function photoNumber(path: string): number | null {
  const match = /\/(\d{1,15})\.[A-Za-z]+$/.exec(path);
  return match === null ? null : Number(match[1]);
}

function albumOrder(photos: readonly string[]): string[] {
  const unique = [...new Set(photos)];
  if (unique.every((path) => photoNumber(path) !== null)) {
    unique.sort((a, b) => (photoNumber(a) ?? 0) - (photoNumber(b) ?? 0));
  }
  return unique;
}

/** Номера фото двух строк идут подряд (с разрывом до ALBUM_GAP). */
function sameAlbum(a: readonly string[], b: readonly string[]): boolean {
  const numbersA = a.map(photoNumber);
  const numbersB = b.map(photoNumber);
  if (numbersA.some((n) => n === null) || numbersB.some((n) => n === null)) return false;
  const [minA, maxA] = [Math.min(...(numbersA as number[])), Math.max(...(numbersA as number[]))];
  const [minB, maxB] = [Math.min(...(numbersB as number[])), Math.max(...(numbersB as number[]))];
  return Math.min(Math.abs(minB - maxA), Math.abs(minA - maxB)) <= ALBUM_GAP;
}

interface Draft {
  title: string;
  description: string | null;
  priceKopecks: number;
  photos: string[];
  rows: number[];
}

type PostColumns = Record<keyof typeof POST_COLUMNS, number>;

type PostResult =
  | { readonly skip: SkipReason }
  | {
      readonly draft: Draft;
      readonly multiPrice: boolean;
      readonly contactLinesRemoved: number;
    };

/** Строка листа «поставщики» → черновик товара или причина пропуска. */
function parsePost(row: readonly XlsxCell[], po: PostColumns, rowNumber: number): PostResult {
  const photos = cellText(row[po.photos])
    .split(';')
    .map((path) => path.trim())
    .filter((path) => path !== '');
  if (photos.length === 0) return { skip: 'no_photos' };
  if (!photos.every(safePhotoPath)) return { skip: 'unsafe_photo_path' };

  const prices = parsePrices(row[po.price]);
  if (prices.length === 0) return { skip: 'no_price' };
  const price = Math.min(...prices);
  if (price < PRICE_MIN_RUB || price > PRICE_MAX_RUB) return { skip: 'price_out_of_range' };

  const title = withoutContacts(cellText(row[po.title]));
  const description = withoutContacts(cellText(row[po.description]));
  const titleLine = title.text.replace(/\s*\n\s*/g, ' ');
  const firstLine = description.text.split('\n').find((line) => line.trim() !== '') ?? '';
  const finalTitle =
    titleLine !== ''
      ? truncate(titleLine, TITLE_MAX)
      : truncate(firstLine.trim(), DERIVED_TITLE_MAX);
  if (finalTitle === '') return { skip: 'no_title' };
  return {
    draft: {
      title: finalTitle,
      description: description.text === '' ? null : truncate(description.text, DESCRIPTION_MAX),
      priceKopecks: price * 100,
      photos,
      rows: [rowNumber],
    },
    multiPrice: prices.length > 1,
    contactLinesRemoved: title.removed + description.removed,
  };
}

export function planSadovodImport(sheets: ReadonlyMap<string, XlsxSheet>): ImportPlan {
  const channels = sheetOf(sheets, CHANNELS_SHEET);
  const posts = sheetOf(sheets, POSTS_SHEET);
  const ch = columnsOf(channels, CHANNELS_SHEET, CHANNEL_COLUMNS);
  const po = columnsOf(posts, POSTS_SHEET, POST_COLUMNS);

  // ─── Поставщики ────────────────────────────────────────────────────────────
  type Accepted = Omit<ImportSupplier, 'products'> & { drafts: Draft[] };
  const accepted = new Map<string, Accepted>();
  const excludedReason = new Map<string, string>();
  for (const row of channels.slice(1)) {
    const name = cellText(row[ch.name]);
    if (name === '') continue;
    const kind = cellText(row[ch.kind]).toLowerCase();
    const mapping = SADOVOD_KINDS[kind];
    const slug = channelSlug(cellText(row[ch.channel]));
    const telegram = cellText(row[ch.telegram]);
    const reason =
      cellText(row[ch.checked]).toLowerCase() !== 'да'
        ? 'не проверен перекрёстно'
        : mapping === undefined
          ? `нет категории для вида товаров «${kind}» (sadovod-categories.ts)`
          : 'exclude' in mapping
            ? mapping.exclude
            : slug === null
              ? 'нет ссылки на канал t.me/…'
              : !validateContact('telegram', telegram).ok
                ? 'неверный Telegram-контакт'
                : accepted.has(name)
                  ? 'поставщик повторяется в листе «каналы»'
                  : null;
    if (reason !== null || mapping === undefined || 'exclude' in mapping || slug === null) {
      excludedReason.set(name, reason ?? 'исключён');
      continue;
    }
    const address = cellText(row[ch.address]);
    accepted.set(name, {
      externalRef: `${SADOVOD_SOURCE}:${slug}`,
      name,
      description: address === '' ? null : `Садовод, ${address}`,
      telegram,
      category: { root: mapping.root, sub: mapping.sub },
      drafts: [],
    });
  }

  // ─── Посты ────────────────────────────────────────────────────────────────
  const skipped: SkippedRow[] = [];
  const excludedRows = new Map<string, number>();
  let rows = 0;
  let mergedRows = 0;
  let multiPrice = 0;
  let contactLinesRemoved = 0;
  for (const [index, row] of posts.slice(1).entries()) {
    const rowNumber = index + 2;
    const supplierName = cellText(row[po.supplier]);
    if (supplierName === '' && cellText(row[po.photos]) === '') continue;
    rows += 1;
    if (excludedReason.has(supplierName)) {
      excludedRows.set(supplierName, (excludedRows.get(supplierName) ?? 0) + 1);
      continue;
    }
    const supplier = accepted.get(supplierName);
    if (supplier === undefined) {
      skipped.push({ row: rowNumber, supplier: supplierName, reason: 'unknown_supplier' });
      continue;
    }
    const result = parsePost(row, po, rowNumber);
    if ('skip' in result) {
      skipped.push({ row: rowNumber, supplier: supplierName, reason: result.skip });
      continue;
    }
    contactLinesRemoved += result.contactLinesRemoved;
    const { draft } = result;
    const last = supplier.drafts.at(-1);
    if (
      last !== undefined &&
      last.title === draft.title &&
      last.description === draft.description &&
      last.priceKopecks === draft.priceKopecks &&
      sameAlbum(last.photos, draft.photos)
    ) {
      last.photos.push(...draft.photos);
      last.rows.push(rowNumber);
      mergedRows += 1;
      continue;
    }
    if (result.multiPrice) multiPrice += 1;
    supplier.drafts.push(draft);
  }

  // ─── План ─────────────────────────────────────────────────────────────────
  const suppliers: ImportSupplier[] = [];
  for (const { drafts, ...supplier } of accepted.values()) {
    const refs = new Set<string>();
    const products: ImportProduct[] = [];
    for (const draft of drafts) {
      const photos = albumOrder(draft.photos).slice(0, MAX_PRODUCT_PHOTOS);
      const first = photos[0] ?? '';
      const post = photoNumber(first) ?? first.split('/').at(-1);
      const externalRef = `${supplier.externalRef}:${post}`;
      if (refs.has(externalRef)) {
        for (const row of draft.rows) {
          skipped.push({ row, supplier: supplier.name, reason: 'duplicate_post' });
        }
        continue;
      }
      refs.add(externalRef);
      products.push({
        externalRef,
        title: draft.title,
        description: draft.description,
        priceKopecks: draft.priceKopecks,
        photos,
        rows: draft.rows,
      });
    }
    suppliers.push({ ...supplier, products });
  }
  const excluded = [...excludedReason].map(([name, reason]) => ({
    name,
    reason,
    rows: excludedRows.get(name) ?? 0,
  }));
  skipped.sort((a, b) => a.row - b.row);
  return {
    source: SADOVOD_SOURCE,
    suppliers,
    excluded,
    skipped,
    stats: { rows, mergedRows, multiPrice, contactLinesRemoved },
  };
}
