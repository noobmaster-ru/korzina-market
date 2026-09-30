import { strFromU8, unzipSync } from 'fflate';

// Чтение книги Excel (xlsx) для импорта каталога (PLAN §9 «Задел под импорт»): листы по имени,
// значения ячеек — строки, числа и логические. Формат — zip с XML (ECMA-376): имена листов — в
// xl/workbook.xml, файлы листов — по связям xl/_rels/workbook.xml.rels, общие строки —
// xl/sharedStrings.xml. Стили, формулы, даты как даты и объединённые ячейки импорту не нужны:
// читаем только значения. Своя небольшая читалка вместо тяжёлой библиотеки: так пишут книги и
// openpyxl (строки внутри листа), и Excel (общие строки).

export type XlsxCell = string | number | boolean | null;
/** Строки листа по порядку (с первой); ячейки — по колонкам, пропуски — `null`. */
export type XlsxSheet = readonly (readonly XlsxCell[])[];

export class XlsxError extends Error {
  override readonly name = 'XlsxError';
}

const ENTITIES: Readonly<Record<string, string>> = {
  lt: '<',
  gt: '>',
  amp: '&',
  quot: '"',
  apos: "'",
};

/** Сущности XML и экранирование Excel `_xHHHH_` (так он пишет управляющие символы, например CR). */
function unescapeXml(value: string): string {
  return value
    .replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-z]+);/g, (match, entity: string) => {
      if (entity.startsWith('#x'))
        return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
      if (entity.startsWith('#')) return String.fromCodePoint(Number.parseInt(entity.slice(1), 10));
      return ENTITIES[entity] ?? match;
    })
    .replace(/_x([0-9a-fA-F]{4})_/g, (_, hex: string) =>
      String.fromCharCode(Number.parseInt(hex, 16)),
    );
}

function attributes(tag: string): Map<string, string> {
  const result = new Map<string, string>();
  for (const [, name = '', value = ''] of tag.matchAll(/([\w:]+)="([^"]*)"/g)) {
    result.set(name, unescapeXml(value));
  }
  return result;
}

/** Текст элемента со строкой: все `<t>` подряд (у форматированной строки их несколько). */
function textOf(xml: string): string {
  // Фонетические подсказки (`<rPh>`, японский) в значение не входят.
  const withoutPhonetic = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
  let text = '';
  for (const [, inner = ''] of withoutPhonetic.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)) {
    text += unescapeXml(inner);
  }
  return text;
}

/** «AB12» → 27 (колонка с 0) и 12 (строка с 1). */
function cellPosition(ref: string): { column: number; row: number } | null {
  const match = /^([A-Z]{1,3})(\d+)$/.exec(ref);
  if (match === null) return null;
  let column = 0;
  for (const letter of match[1] ?? '') column = column * 26 + (letter.charCodeAt(0) - 64);
  return { column: column - 1, row: Number(match[2]) };
}

function cellValue(type: string | undefined, inner: string, sharedStrings: string[]): XlsxCell {
  if (type === 'inlineStr') return textOf(/<is>([\s\S]*?)<\/is>/.exec(inner)?.[1] ?? '');
  const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
  if (raw === undefined) return null;
  const value = unescapeXml(raw);
  switch (type) {
    case 's': {
      const shared = sharedStrings[Number(value)];
      if (shared === undefined) throw new XlsxError(`нет общей строки №${value}`);
      return shared;
    }
    case 'str':
    case 'd':
      return value;
    case 'b':
      return value === '1';
    case 'e':
      return null;
    default: {
      const number = Number(value);
      return Number.isFinite(number) ? number : value;
    }
  }
}

function readSheet(xml: string, sharedStrings: string[]): XlsxSheet {
  const rows: XlsxCell[][] = [];
  let nextRow = 1;
  for (const [, rowAttrs = '', rowBody = ''] of xml.matchAll(
    /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g,
  )) {
    const rowNumber = Number(attributes(rowAttrs).get('r') ?? nextRow);
    nextRow = rowNumber + 1;
    const cells: XlsxCell[] = [];
    let nextColumn = 0;
    for (const [, cellAttrs = '', , cellBody = ''] of rowBody.matchAll(
      /<c\b([^>]*?)(\/>|>([\s\S]*?)<\/c>)/g,
    )) {
      const attrs = attributes(cellAttrs);
      const position = cellPosition(attrs.get('r') ?? '');
      const column = position?.column ?? nextColumn;
      nextColumn = column + 1;
      const value = cellValue(attrs.get('t'), cellBody, sharedStrings);
      while (cells.length < column) cells.push(null);
      cells[column] = value;
    }
    while (rows.length < rowNumber - 1) rows.push([]);
    rows[rowNumber - 1] = cells;
  }
  return rows;
}

/** Листы книги в порядке книги. Битый архив или нет нужных частей — `XlsxError`. */
export function readXlsx(data: Uint8Array): Map<string, XlsxSheet> {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(data, { filter: (file) => file.name.startsWith('xl/') });
  } catch (error) {
    throw new XlsxError(`не xlsx: ${(error as Error).message}`);
  }
  const part = (name: string): string | null => {
    const bytes = files[name];
    return bytes === undefined ? null : strFromU8(bytes);
  };
  const workbook = part('xl/workbook.xml');
  const rels = part('xl/_rels/workbook.xml.rels');
  if (workbook === null || rels === null) throw new XlsxError('нет xl/workbook.xml или его связей');

  const targets = new Map<string, string>();
  for (const [tag] of rels.matchAll(/<Relationship\b[^>]*>/g)) {
    const attrs = attributes(tag);
    const id = attrs.get('Id');
    const target = attrs.get('Target');
    if (id === undefined || target === undefined) continue;
    targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`);
  }

  const sharedXml = part('xl/sharedStrings.xml');
  const sharedStrings =
    sharedXml === null
      ? []
      : [...sharedXml.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(([, inner = '']) => textOf(inner));

  const sheets = new Map<string, XlsxSheet>();
  for (const [tag] of workbook.matchAll(/<sheet\b[^>]*>/g)) {
    const attrs = attributes(tag);
    const name = attrs.get('name');
    const target = targets.get(attrs.get('r:id') ?? '');
    if (name === undefined || target === undefined) continue;
    const xml = part(target);
    if (xml === null) throw new XlsxError(`нет листа «${name}» (${target})`);
    sheets.set(name, readSheet(xml, sharedStrings));
  }
  return sheets;
}
