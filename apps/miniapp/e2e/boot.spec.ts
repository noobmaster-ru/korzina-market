import { expect, type Locator, type Page, test } from '@playwright/test';
import { DEV_INIT_DATA } from '../playwright.config.ts';
import { mockApi } from './mock-api.ts';

// Скелетон главной из index.html (§5.3, этап 3.9): закрывает каркас, пока нет данных старта, и
// повторяет его геометрию — хедер, поиск, нав-бар, место InfoCard, блок «ТОП товары недели»
// (этап 6.5) и плитки [9294, 9451]. Уходит, когда экран получил данные. Цвета сверяет
// test/boot-skeleton.test.ts.

const boot = '#boot';
const app = '[data-tab-pane="home"]';

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

async function box(locator: Locator): Promise<Box> {
  const rect = await locator.boundingBox();
  if (rect === null) throw new Error(`нет бокса у ${locator}`);
  return rect;
}

/** Совпадение до 0,5 CSS px — меньше device px кадра @3x не бывает, остальное — ошибка. */
function expectSameBox(actual: Box, expected: Box, what: string): void {
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    expect(Math.abs(actual[key] - expected[key]), `${what}: ${key}`).toBeLessThanOrEqual(0.5);
  }
}

/** Держит ответ bootstrap до release(): мок отвечает после него (route.fallback). */
async function holdBootstrap(page: Page): Promise<() => void> {
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/bootstrap', async (route) => {
    await held;
    await route.fallback();
  });
  return release;
}

async function expectBootLayout(page: Page, font?: string): Promise<void> {
  await mockApi(page, { access: 'trial' });
  const release = await holdBootstrap(page);
  await page.goto('/home');

  // Данных ещё нет: каркас под скелетом уже нарисован, скелетон — поверх.
  await expect(page.locator(`${app} header`)).toBeAttached();
  await expect(page.locator(boot)).toBeVisible();

  if (font !== undefined) {
    // Системные шрифты macOS и Linux имеют разную cap-высоту. Проверяем геометрию с другим
    // шрифтом и у каркаса, и у скелетона: фиксированная высота блока, снятая на Mac, не подходит.
    await page.addStyleTag({
      content: `:root { --font-sans: ${font}; } #boot { font-family: ${font}; }`,
    });
  }

  const pairs: [string, string, string][] = [
    ['хедер', '.boot-header', `${app} header > div:first-child`],
    ['логотип', '.boot-logo', `${app} header > div:nth-child(2)`],
    ['сердце', '.boot-heart', `${app} header button`],
    ['поиск', '.boot-search', `${app} label[data-variant="hero"]`],
    ['лупа', '.boot-search svg', `${app} label[data-variant="hero"] svg`],
    ['нав-бар', '.boot-nav', 'nav'],
    ['активный таб', '.boot-nav b', 'nav button[aria-current="page"]'],
  ];
  for (const [what, skeleton, real] of pairs) {
    expectSameBox(
      await box(page.locator(`${boot} ${skeleton}`)),
      await box(page.locator(real)),
      what,
    );
  }
  // Иконки остальных табов — по центрам кнопок.
  const icons = page.locator(`${boot} .boot-nav > svg`);
  const buttons = page.locator('nav button:not([aria-current])');
  await expect(icons).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    const icon = await box(icons.nth(i));
    const button = await box(buttons.nth(i));
    expect(Math.abs(icon.x + icon.width / 2 - (button.x + button.width / 2))).toBeLessThan(0.5);
    expect(Math.abs(icon.y + icon.height / 2 - (button.y + button.height / 2))).toBeLessThan(0.5);
  }
  const card = await box(page.locator(`${boot} .boot-card`));
  const block = await box(page.locator(`${boot} .boot-block`));
  const tiles = page.locator(`${boot} .boot-tiles i`);
  const skeletonTiles = [await box(tiles.nth(0)), await box(tiles.nth(1)), await box(tiles.nth(3))];

  release();
  await expect(page.locator(boot)).toHaveCount(0);

  // Карточка — на месте заготовки. Её высота — по тексту (шрифт платформы), поэтому блок и
  // плитки сверяются от низа карточки: зазоры 14, колонки и ряды — как у скелетона. Блок той же
  // высоты и со скелетонами карточек, и с товарами — ждать товаров Hot не нужно.
  const info = await box(page.locator(`${app} section`).first());
  expectSameBox({ ...info, height: card.height }, card, 'карточка');
  const shift = info.y + info.height - (card.y + card.height);
  const topProducts = page.locator(`${app} section`, {
    has: page.getByRole('heading', { name: 'ТОП товары недели' }),
  });
  expectSameBox(await box(topProducts), { ...block, y: block.y + shift }, 'блок «ТОП товары»');
  const realTiles = page.locator(`${app} [data-variant="home"] > *`);
  for (const [i, index] of [0, 1, 3].entries()) {
    const real = await box(realTiles.nth(index));
    const skeleton = skeletonTiles[i];
    if (skeleton === undefined) throw new Error('нет плитки скелетона');
    expectSameBox(real, { ...skeleton, y: skeleton.y + shift }, `плитка ${index + 1}`);
  }
}

test('скелетон повторяет каркас главной и уходит с данными старта', async ({ page }) => {
  await expectBootLayout(page);
});

test('скелетон: высота блока «ТОП товары» учитывает метрики шрифта', async ({ page }) => {
  await expectBootLayout(page, '"Times New Roman", serif');
});

test('старт без данных (bootstrap отказал) — скелетон тоже уходит', async ({ page }) => {
  await mockApi(page);
  // 4xx не повторяется (api/query-client.ts); на 5xx скелетон дождался бы двух повторов.
  await page.route('**/api/v1/bootstrap', (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ error: { code: 'forbidden', message: 'Нет доступа' } }),
    }),
  );
  await page.goto('/home');
  await expect(page.locator(`${app} header`)).toBeVisible();
  await expect(page.locator(boot)).toHaveCount(0);
});

test('launch params во фрагменте — один bootstrap, из шага 0 до загрузки JS (§5.3)', async ({
  page,
}) => {
  const calls = await mockApi(page);
  const order: string[] = [];
  page.on('request', (request) => order.push(new URL(request.url()).pathname));
  const launch = new URLSearchParams({
    tgWebAppData: DEV_INIT_DATA,
    tgWebAppVersion: '9.1',
    tgWebAppPlatform: 'ios',
    tgWebAppThemeParams: '{}',
  });
  await page.goto(`/#${launch}`);
  await expect(page.getByText('ВАЖНО!')).toBeVisible();

  expect(calls.filter((call) => call === 'GET /api/v1/bootstrap')).toHaveLength(1);
  // Запрос ушёл из инлайн-скрипта <head>: приложение без модуля клиента API его сделать не могло
  // (main.tsx браузер запрашивает ещё раньше — его находит сканер предзагрузки).
  expect(order.indexOf('/api/v1/bootstrap')).toBeGreaterThan(-1);
  expect(order.indexOf('/api/v1/bootstrap')).toBeLessThan(order.indexOf('/src/api/client.ts'));
});
