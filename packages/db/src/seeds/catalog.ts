import { type Kysely, sql, type Transaction } from 'kysely';
import type { DuplicatePolicy, TileTargetType } from '../enums.ts';
import type { DB } from '../generated/db.ts';
import type { FaqAnswerBlock } from '../json.ts';

// Сиды этапа 1.7 (PLAN §9, §11; TEXTS.md раздел 2): плитки, корневые категории под них,
// пример подкатегорий, FAQ приложения, тариф и настройки по умолчанию. Это стартовый контент
// для dev, staging и прода: дальше его правят в админке. Демо-поставщиков и товаров нет —
// контент не выдумываем (CLAUDE.md, правило 2).
//
// Идемпотентность — «заполнить пустое»: раздел пишется, только если его таблицы пусты.
// Повторный запуск ничего не дублирует и не затирает правки из админки (переименованную
// плитку нельзя сопоставить с сидом по названию, а удалённую не нужно воскрешать).
//
// kysely-ctl (`pnpm db:seed`) запускает каждый файл src/seeds/*.ts с экспортом `seed`, поэтому
// контент и код лежат в одном файле: соседний модуль без `seed` kysely-ctl считал бы
// сломанным сидом и печатал предупреждение.

// ─── Контент ────────────────────────────────────────────────────────────────

export interface SeedTile {
  readonly title: string;
  readonly target_type: TileTargetType;
}

/**
 * Плитки главной и каталога [9294, 9297] в порядке TEXTS.md «Плитки»; `sort_order` — индекс.
 * «Поставщики» и «Акции» ведут на свои экраны (§9 `tiles`), остальные — на корневую категорию
 * с тем же названием. Картинок нет до бренд-ассетов заказчика (§19 п. 25): `image_key` NULL.
 * [уточнить] Полный список плиток — «полный список [уточнить]» в TEXTS.md.
 */
export const SEED_TILES: readonly SeedTile[] = [
  { title: 'Поставщики', target_type: 'suppliers' },
  { title: 'Акции', target_type: 'promo' },
  { title: 'Новый Год', target_type: 'category' },
  { title: 'Женщинам', target_type: 'category' },
  { title: 'Мужчинам', target_type: 'category' },
  { title: 'Одежда для детей', target_type: 'category' },
  { title: 'Обувь', target_type: 'category' },
  { title: 'Сумки', target_type: 'category' },
  { title: 'Головные уборы', target_type: 'category' },
  { title: 'Текстиль', target_type: 'category' },
  { title: 'Аксессуары', target_type: 'category' },
  { title: 'Игрушки', target_type: 'category' },
  { title: 'Товары для дома', target_type: 'category' },
  { title: 'Косметика и парфюмерия', target_type: 'category' },
  { title: 'Канцтовары', target_type: 'category' },
];

/**
 * Корневые категории — плитки с `target_type = 'category'` в том же порядке. Тот же порядок
 * у чипов шторки фильтра поставщиков [9315]: «Новый Год», «Женщинам», «Мужчинам», …
 */
export const SEED_ROOT_CATEGORIES: readonly string[] = SEED_TILES.filter(
  (tile) => tile.target_type === 'category',
).map((tile) => tile.title);

/**
 * Подкатегории: только пример из TEXTS.md «Категория» для «Женщинам» [9299], порядок как на
 * скрине. [уточнить] Полное дерево — контент заказчика (на 9298 видны и подкатегории
 * «Мужчинам», в TEXTS.md их нет). Без подкатегорий в категорию нельзя положить товар (§9),
 * их заводят в админке.
 */
export const SEED_SUBCATEGORIES: Readonly<Record<string, readonly string[]>> = {
  Женщинам: [
    'Блузки и рубашки',
    'Большие размеры',
    'Нижнее белье',
    'Платья',
    'Пляжная одежда',
    'Футболки и топы',
  ],
};

export interface SeedFaqItem {
  readonly question: string;
  readonly answer_blocks: readonly FaqAnswerBlock[];
}

const p = (text: string): FaqAnswerBlock => ({ type: 'paragraph', text });

/**
 * FAQ приложения [9306–9313] — 1 в 1 с TEXTS.md, разбивка на абзацы и списки — по скринам.
 * Бренд конкурента заменён плейсхолдерами до бренд-ассетов заказчика (§1 решение 8, §19 п. 25,
 * TEXTS.md «Плейсхолдеры»). Где склонение не ложится на `{BRAND}`, форма — отдельным
 * плейсхолдером:
 *   `{BRAND}`      — именительный падеж («БАЗА — это каталог…»);
 *   `{BRAND_PREP}` — предложный («Подписка в БАЗЕ…»);
 *   `{BRAND_ACC}`  — винительный («…заказывать через БАЗУ?»).
 * Подстановки при выдаче пока нет нигде (как и у тарифа «Подписка {BRAND}»): её добавят вместе
 * с названием от заказчика [уточнить: бренд]; до этого тексты можно поправить в админке.
 */
export const SEED_FAQ: readonly SeedFaqItem[] = [
  {
    question: 'Как оформить заказ?',
    answer_blocks: [
      p('{BRAND} — это каталог поставщиков, а не интернет-магазин.'),
      {
        type: 'bullets',
        items: [
          'Откройте пост поставщика.',
          'Перейдите по ссылке в посте.',
          'Изучите ассортимент и условия.',
          'Свяжитесь с поставщиком напрямую.',
          'Согласуйте заказ, доставку и оплату.',
        ],
      },
      p('Все заказы оформляются напрямую у поставщиков.'),
    ],
  },
  // ⚠️ Вопрос про MAX, а версии в MAX у нас пока нет [решение 10]. Оставлять ли пункт —
  // [уточнить] (TEXTS.md); до решения — 1 в 1.
  {
    question: 'В MAX у некоторых поставщиков указана ссылка на Telegram. Как сделать заказ?',
    answer_blocks: [
      p('Некоторые поставщики пока принимают заказы через Telegram.'),
      p(
        'Если у вас нет возможности открыть Telegram, рекомендуем выбирать поставщиков с сайтом, VK, WhatsApp или другими способами связи.',
      ),
      p('Мы постепенно обновляем контакты поставщиков и добавляем альтернативные способы связи.'),
    ],
  },
  // ⚠️ Конфликт #4 TEXTS.md: «конкурсам … ценные призы» — конкурсов в нашем объёме нет.
  // Оставляем 1 в 1 до решения [уточнить].
  {
    question: 'Подписка оплачивается один раз или каждый месяц?',
    answer_blocks: [
      p('Подписка в {BRAND_PREP} является ежемесячной.'),
      p(
        'Продлевая подписку, Вы сохраняете доступ к ежедневным обновлениям, интересным конкурсам и возможность выиграть ценные призы.',
      ),
    ],
  },
  {
    question: 'Почему доставка платная?',
    answer_blocks: [
      p('Мы не занимаемся доставкой товаров.'),
      p(
        'Стоимость доставки устанавливают транспортные компании. Цена зависит от веса, объёма груза, региона и выбранного способа доставки.',
      ),
    ],
  },
  // «✔» стоят внутри абзаца, а не маркированным списком [9310].
  {
    question: 'Можно ли оформить возврат?',
    answer_blocks: [
      p('Условия возврата зависят от конкретного поставщика.'),
      p(
        'Перед оплатой обязательно уточняйте: ✔ возможность возврата; ✔ сроки возврата; ✔ условия обмена товара.',
      ),
      p('Все договорённости происходят напрямую между покупателем и поставщиком.'),
    ],
  },
  {
    question: 'Кто принимает оплату за заказ?',
    answer_blocks: [
      p('Оплата производится напрямую поставщику.'),
      p(
        '{BRAND} не принимает оплату за товары и не участвует в сделках между покупателем и продавцом.',
      ),
    ],
  },
  {
    question: 'Почему поставщик не отвечает сразу?',
    answer_blocks: [
      p('У многих поставщиков большой поток обращений.'),
      p(
        'Ответ может поступить в течение суток. Пожалуйста, дождитесь ответа и не отправляйте одно и то же сообщение многократно.',
      ),
    ],
  },
  {
    question: 'Безопасно ли заказывать через {BRAND_ACC}?',
    answer_blocks: [
      p('Мы собираем поставщиков в одном месте и проверяем их перед размещением.'),
      p(
        'Однако перед оплатой всегда уточняйте условия работы, доставки и возврата непосредственно у поставщика.',
      ),
    ],
  },
];

/**
 * Тариф по умолчанию (§8.1): 499 ₽ [решение 6] в копейках, 299 ⭐, месяц триала [решение 7],
 * период 30 дней (§19 п. 5). Совпадает со строкой миграции 20260927100100.
 */
export const SEED_PLAN = {
  title: 'Подписка {BRAND}',
  period_label: '/мес',
  price_rub: 49_900,
  price_xtr: 299,
  trial_days: 30,
  period_days: 30,
} as const;

/**
 * Настройки по умолчанию (§11). Флаги оплаты выключены: их включает админ в админке (§8.2), когда
 * способ оплаты готов. ЮKassa — с этапа 5 (до него оплаты нет, шторка 3.8 — заглушка), Stars —
 * ещё и после юридической оценки (§20, §19 п. 28 [уточнить у юриста]). Наценка на курс 0
 * (§19 п. 14), дубль оплаты — возврат (§19 п. 9), лимиты 120 и 30 запросов в минуту (§6.4),
 * FAQ бота через 660 с (§10). Совпадают со значениями по умолчанию колонок `app_settings`.
 */
export const SEED_SETTINGS = {
  yookassa_enabled_in_bot: false,
  yookassa_enabled_in_miniapp: false,
  stars_enabled: false,
  kzt_markup_percent: 0,
  duplicate_policy: 'refund' satisfies DuplicatePolicy,
  rate_limit_per_min: 120,
  search_rate_limit_per_min: 30,
  faq_delay_s: 660,
} as const;

// ─── Запись ─────────────────────────────────────────────────────────────────

/** `inserted` — раздел записан; `kept` — в таблицах уже есть данные, раздел не тронут. */
export type SeedOutcome = 'inserted' | 'kept';

export interface CatalogSeedResult {
  readonly plan: SeedOutcome;
  readonly settings: SeedOutcome;
  /** Корневые категории, подкатегории и плитки — один раздел: плитки ссылаются на категории. */
  readonly catalog: SeedOutcome;
  readonly faq: SeedOutcome;
}

/**
 * Идемпотентно наполняет пустые разделы. Одна транзакция под advisory-блокировкой: два
 * параллельных запуска не запишут раздел дважды. Можно запускать и в проде.
 */
export async function seedCatalog(db: Kysely<DB>): Promise<CatalogSeedResult> {
  return db.transaction().execute(async (trx) => {
    await sql`SELECT pg_advisory_xact_lock(hashtext('tema:seed:catalog'))`.execute(trx);
    return {
      plan: await seedPlan(trx),
      settings: await seedSettings(trx),
      catalog: await seedCatalogTree(trx),
      faq: await seedFaq(trx),
    };
  });
}

async function isEmpty(
  trx: Transaction<DB>,
  table: 'plans' | 'tiles' | 'categories' | 'faq_items',
) {
  const row = await trx.selectFrom(table).select(sql`1`.as('one')).limit(1).executeTakeFirst();
  return row === undefined;
}

/**
 * Тариф создаёт миграция; сид возвращает его только в пустую таблицу. Если тарифы есть, но все
 * выключены, — это решение админа, сид его не отменяет.
 */
async function seedPlan(trx: Transaction<DB>): Promise<SeedOutcome> {
  if (!(await isEmpty(trx, 'plans'))) return 'kept';
  await trx.insertInto('plans').values(SEED_PLAN).execute();
  return 'inserted';
}

/** Строку настроек создаёт миграция; сид создаёт её, только если её нет. */
async function seedSettings(trx: Transaction<DB>): Promise<SeedOutcome> {
  const result = await trx
    .insertInto('app_settings')
    .values({ id: true, ...SEED_SETTINGS })
    .onConflict((oc) => oc.column('id').doNothing())
    .executeTakeFirst();
  return result.numInsertedOrUpdatedRows === 1n ? 'inserted' : 'kept';
}

async function seedCatalogTree(trx: Transaction<DB>): Promise<SeedOutcome> {
  if (!(await isEmpty(trx, 'tiles')) || !(await isEmpty(trx, 'categories'))) return 'kept';

  const roots = await trx
    .insertInto('categories')
    .values(SEED_ROOT_CATEGORIES.map((title, index) => ({ title, sort_order: index })))
    .returning(['id', 'title'])
    .execute();
  const rootId = new Map(roots.map((row) => [row.title, row.id]));
  const idOf = (title: string): string => {
    const id = rootId.get(title);
    if (id === undefined) throw new Error(`сид: нет корневой категории «${title}»`);
    return id;
  };

  const subcategories = Object.entries(SEED_SUBCATEGORIES).flatMap(([parent, titles]) =>
    titles.map((title, index) => ({ parent_id: idOf(parent), title, sort_order: index })),
  );
  if (subcategories.length > 0) {
    await trx.insertInto('categories').values(subcategories).execute();
  }

  await trx
    .insertInto('tiles')
    .values(
      SEED_TILES.map((tile, index) => ({
        title: tile.title,
        target_type: tile.target_type,
        target_id: tile.target_type === 'category' ? idOf(tile.title) : null,
        image_key: null,
        sort_order: index,
      })),
    )
    .execute();
  return 'inserted';
}

async function seedFaq(trx: Transaction<DB>): Promise<SeedOutcome> {
  if (!(await isEmpty(trx, 'faq_items'))) return 'kept';
  await trx
    .insertInto('faq_items')
    .values(
      SEED_FAQ.map((item, index) => ({
        question: item.question,
        // jsonb пишется строкой: pg превратил бы JS-массив в массив PostgreSQL (src/json.ts).
        answer_blocks: JSON.stringify(item.answer_blocks),
        sort_order: index,
      })),
    )
    .execute();
  return 'inserted';
}

/** Точка входа kysely-ctl (`pnpm db:seed`). */
export async function seed(db: Kysely<DB>): Promise<void> {
  const result = await seedCatalog(db);
  console.info(
    `catalog seed: тариф ${result.plan}, настройки ${result.settings}, ` +
      `категории и плитки ${result.catalog}, FAQ ${result.faq}`,
  );
}
