import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readXlsx, XlsxError } from '../../src/catalog/import/xlsx.ts';

// Читалка xlsx импорта каталога: книга собирается здесь же (zip с XML), как её пишут openpyxl
// (строки внутри листа) и Excel (общие строки, форматированный текст, пропуски ячеек).

function book(parts: Readonly<Record<string, string>>): Uint8Array {
  return zipSync(
    Object.fromEntries(Object.entries(parts).map(([name, xml]) => [name, strToU8(xml)])),
  );
}

const WORKBOOK = `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheets><sheet name="каналы" sheetId="1" r:id="rId1"/><sheet name="посты" sheetId="2" r:id="rId2"/></sheets></workbook>`;

const RELS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`;

const SHARED = `<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="2">
<si><t>общая</t></si>
<si><r><rPr><b/></rPr><t>форма</t></r><r><t xml:space="preserve">тированная </t></r><rPh sb="0" eb="1"><t>ルビ</t></rPh></si>
</sst>`;

const SHEET1 = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="3" width="20"/></cols><sheetData>
<row r="1" spans="1:3"><c r="A1" t="inlineStr"><is><t>a &amp; b &lt;c&gt; &#8381; &#x1F600; &quot;кавычки&quot;</t></is></c><c r="C1" t="s"><v>0</v></c></row>
<row r="2"/>
<row r="3"><c r="A3" s="1"><v>1500</v></c><c r="B3" t="b"><v>1</v></c><c r="D3" t="s"><v>1</v></c><c r="E3" t="inlineStr"><is><t xml:space="preserve">строка_x000D_
вторая</t></is></c><c r="F3"/><c r="G3" t="e"><v>#N/A</v></c><c r="H3" t="str"><v>формула</v></c><c r="I3"><v>2.5</v></c></row>
</sheetData></worksheet>`;

const SHEET2 = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
<row><c t="inlineStr"><is><t>без адресов</t></is></c><c><v>7</v></c></row>
</sheetData></worksheet>`;

describe('readXlsx', () => {
  it('листы по связям книги (относительный и абсолютный путь), строки внутри листа и общие строки', () => {
    const sheets = readXlsx(
      book({
        '[Content_Types].xml': '<Types/>',
        'xl/workbook.xml': WORKBOOK,
        'xl/_rels/workbook.xml.rels': RELS,
        'xl/sharedStrings.xml': SHARED,
        'xl/worksheets/sheet1.xml': SHEET1,
        'xl/worksheets/sheet2.xml': SHEET2,
      }),
    );
    expect([...sheets.keys()]).toEqual(['каналы', 'посты']);
    expect(sheets.get('каналы')).toEqual([
      ['a & b <c> ₽ 😀 "кавычки"', null, 'общая'],
      [],
      [1500, true, null, 'форматированная ', 'строка\r\nвторая', null, null, 'формула', 2.5],
    ]);
    // Ячейки без адреса — по порядку.
    expect(sheets.get('посты')).toEqual([['без адресов', 7]]);
  });

  it('книга без общих строк (так пишет openpyxl) читается', () => {
    const sheets = readXlsx(
      book({
        'xl/workbook.xml': WORKBOOK.replace(/<sheet name="посты"[^>]*\/>/, ''),
        'xl/_rels/workbook.xml.rels': RELS,
        'xl/worksheets/sheet1.xml':
          '<worksheet><sheetData><row r="1"><c r="B1" t="inlineStr"><is><t>текст</t></is></c></row></sheetData></worksheet>',
      }),
    );
    expect(sheets.get('каналы')).toEqual([[null, 'текст']]);
  });

  it('не xlsx, нет книги или листа — XlsxError', () => {
    expect(() => readXlsx(strToU8('это не zip'))).toThrow(XlsxError);
    expect(() => readXlsx(book({ 'xl/other.xml': '<x/>' }))).toThrow('нет xl/workbook.xml');
    expect(() =>
      readXlsx(book({ 'xl/workbook.xml': WORKBOOK, 'xl/_rels/workbook.xml.rels': RELS })),
    ).toThrow('нет листа «каналы»');
  });
});
