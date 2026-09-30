import { describe, expect, it } from 'vitest';
import {
  ImportFormatError,
  parsePrices,
  planSadovodImport,
  withoutContacts,
} from '../../src/catalog/import/sadovod.ts';
import type { XlsxSheet } from '../../src/catalog/import/xlsx.ts';

// Правила импорта Садовода (решения заказчика 30.09.2026): только проверенные поставщики и
// Telegram-контакт, товар без цены пропускается, из нескольких цен — наименьшая, строки с
// контактами удаляются (paywall), разрезанный по три фото альбом склеивается.

const CHANNELS_HEADER = [
  'поставщик',
  'папка с фото',
  'канал',
  'контакт telegram',
  'телефон',
  'адрес на Садоводе',
  'товары',
  'товаров в файле',
  'проверен перекрёстно',
  'оценка 0-3',
];
const POSTS_HEADER = [
  'имя поставщика',
  'контакт поставщика (telegram)',
  'название товара',
  'цена',
  'описание товара',
  'фотография товара (путь)',
];

const channel = (
  name: string,
  kind: string,
  checked = 'да',
  url = `https://t.me/${name.toLowerCase()}_opt`,
  telegram = `@${name.toLowerCase()}_opt`,
) => [name, name, url, telegram, '+79001234567', 'корпус А, 2Г-54', kind, 1, checked, 3];

const DESCRIPTION = 'Описание A\nЗаказ: @manager_duhi\nДоставка';
/** «й» в разложенном виде (NFD): так бывает в именах из файловой системы macOS. */
const CHAIKA_NFD = 'Чайка';

function sheets(): Map<string, XlsxSheet> {
  const channels: XlsxSheet = [
    CHANNELS_HEADER,
    channel('Duhi', 'Парфюм'),
    [
      'Чайка',
      'Чайка',
      'https://t.me/Chaika_Sad',
      '@chaika_sad',
      '',
      '',
      'женская одежда',
      1,
      'да',
      2,
    ],
    channel('Vape', 'вейпы, электронные сигареты'),
    channel('Novy', 'женская одежда', 'нет'),
    channel('Rakety', 'ракеты'),
    channel('Bezkanala', 'женская одежда', 'да', 'нет канала'),
  ];
  const posts: XlsxSheet = [
    POSTS_HEADER,
    // 2–3: альбом, разрезанный по три фото (номера подряд) — один товар.
    [
      'Duhi',
      '@duhi_opt',
      'Аромат A',
      1000,
      DESCRIPTION,
      'supply_photos/Duhi/105.jpg; supply_photos/Duhi/104.jpg; supply_photos/Duhi/103.jpg',
    ],
    [
      'Duhi',
      '@duhi_opt',
      'Аромат A',
      1000,
      DESCRIPTION,
      'supply_photos/Duhi/102.jpg; supply_photos/Duhi/101.jpg',
    ],
    // 4: тот же текст, но другой пост (разрыв номеров 11) — отдельный товар.
    ['Duhi', '', 'Аромат A', 1000, DESCRIPTION, 'supply_photos/Duhi/90.jpg'],
    // 5: несколько цен — наименьшая; название — первая строка описания.
    [
      'Duhi',
      '',
      '',
      '1800; 3000; 4000',
      'Набор масел — 10 мл\n20 мл 3000 Р',
      'supply_photos/Duhi/80.jpg',
    ],
    ['Duhi', '', 'Без цены', null, '', 'supply_photos/Duhi/70.jpg'],
    ['Duhi', '', 'Дешёвка', 10, '', 'supply_photos/Duhi/60.jpg'],
    ['Duhi', '', 'Хак', 500, '', 'supply_photos/../../etc/passwd'],
    ['Vape', '', 'Жидкость', 500, '', 'supply_photos/Vape/1.jpg'],
    ['Nikto', '', 'Товар', 500, '', 'supply_photos/Nikto/1.jpg'],
    ['Duhi', '', '', 700, '', 'supply_photos/Duhi/50.jpg'],
    // 12: цена строкой с разрядами.
    ['Duhi', '', 'Цена с пробелом', '1 500', '', 'supply_photos/Duhi/40.jpg'],
    // 13: тот же пост, что 2–3 (первое фото 101), но не рядом — дубль.
    ['Duhi', '', 'Аромат A', 1000, DESCRIPTION, 'supply_photos/Duhi/101.jpg'],
    // 14: имя и путь в NFD — поставщик находится, путь приводится к NFC.
    [CHAIKA_NFD, '', 'Платье', 2500, 'Платье\nразмеры 42-48', `supply_photos/${CHAIKA_NFD}/7.jpg`],
    // 15: контакт в названии — название из описания.
    [
      'Чайка',
      '',
      'Пишите @chaika_manager',
      3000,
      'Юбка миди\nткань лён',
      'supply_photos/Чайка/8.jpg',
    ],
    [null, null, null, null, null, null],
  ];
  return new Map([
    ['каналы', channels],
    ['поставщики', posts],
  ]);
}

describe('planSadovodImport', () => {
  const plan = planSadovodImport(sheets());

  it('поставщики: только проверенные, с категорией и каналом; исключённые — с причиной', () => {
    expect(plan.suppliers.map((supplier) => supplier.name)).toEqual(['Duhi', 'Чайка']);
    const [duhi, chaika] = plan.suppliers;
    expect(duhi).toMatchObject({
      externalRef: 'sadovod:duhi_opt',
      description: 'Садовод, корпус А, 2Г-54',
      telegram: '@duhi_opt',
      category: { root: 'Косметика и парфюмерия', sub: 'Парфюмерия' },
    });
    expect(chaika).toMatchObject({
      externalRef: 'sadovod:chaika_sad',
      description: null,
      category: { root: 'Женщинам', sub: 'Одежда' },
    });
    expect(plan.excluded).toEqual([
      { name: 'Vape', reason: expect.stringContaining('15-ФЗ'), rows: 1 },
      { name: 'Novy', reason: 'не проверен перекрёстно', rows: 0 },
      { name: 'Rakety', reason: expect.stringContaining('«ракеты»'), rows: 0 },
      { name: 'Bezkanala', reason: 'нет ссылки на канал t.me/…', rows: 0 },
    ]);
  });

  it('товары: альбом склеен, фото по возрастанию, цены, название из описания, без контактов', () => {
    const [duhi, chaika] = plan.suppliers;
    expect(duhi?.products).toEqual([
      {
        externalRef: 'sadovod:duhi_opt:101',
        title: 'Аромат A',
        description: 'Описание A\nДоставка',
        priceKopecks: 100_000,
        photos: [101, 102, 103, 104, 105].map((n) => `supply_photos/Duhi/${n}.jpg`),
        rows: [2, 3],
      },
      expect.objectContaining({ externalRef: 'sadovod:duhi_opt:90', rows: [4] }),
      expect.objectContaining({
        externalRef: 'sadovod:duhi_opt:80',
        title: 'Набор масел — 10 мл',
        description: 'Набор масел — 10 мл\n20 мл 3000 Р',
        priceKopecks: 180_000,
      }),
      expect.objectContaining({ externalRef: 'sadovod:duhi_opt:40', priceKopecks: 150_000 }),
    ]);
    expect(chaika?.products).toEqual([
      expect.objectContaining({
        externalRef: 'sadovod:chaika_sad:7',
        photos: ['supply_photos/Чайка/7.jpg'],
      }),
      expect.objectContaining({ title: 'Юбка миди', description: 'Юбка миди\nткань лён' }),
    ]);
    expect(chaika?.products[0]?.photos[0]).toBe('supply_photos/Чайка/7.jpg'.normalize('NFC'));
  });

  it('пропущенные строки — по причинам; счётчики', () => {
    expect(plan.skipped.map(({ row, reason }) => [row, reason])).toEqual([
      [6, 'no_price'],
      [7, 'price_out_of_range'],
      [8, 'unsafe_photo_path'],
      [10, 'unknown_supplier'],
      [11, 'no_title'],
      [13, 'duplicate_post'],
    ]);
    expect(plan.stats).toEqual({ rows: 14, mergedRows: 1, multiPrice: 1, contactLinesRemoved: 5 });
  });

  it('нет листа или колонки — ImportFormatError с названием', () => {
    expect(() => planSadovodImport(new Map([['каналы', [CHANNELS_HEADER]]]))).toThrow(
      'нет листа «поставщики»',
    );
    const broken = sheets();
    broken.set('каналы', [CHANNELS_HEADER.filter((title) => title !== 'товары')]);
    expect(() => planSadovodImport(broken)).toThrow(ImportFormatError);
  });
});

describe('помощники', () => {
  it('parsePrices: числа, строки через «;», разряды; мусор отбрасывается', () => {
    expect(parsePrices(1000)).toEqual([1000]);
    expect(parsePrices('1000; 900')).toEqual([1000, 900]);
    expect(parsePrices('1 500; 2 000')).toEqual([1500, 2000]);
    expect(parsePrices('договорная; 0; -5')).toEqual([]);
    expect(parsePrices(12.5)).toEqual([]);
    expect(parsePrices(null)).toEqual([]);
  });

  it('withoutContacts: строки с @username, ссылкой и телефоном убраны, пустые строки схлопнуты', () => {
    expect(
      withoutContacts(
        'Платье\n\n\n\nЗаказ @shop_manager\nt.me/shop\n+7 900 123-45-67\nРазмеры 42–48',
      ),
    ).toEqual({ text: 'Платье\n\nРазмеры 42–48', removed: 3 });
  });
});
