import { expect, test } from '@playwright/test';
import { BLOUSES, LIST, mockApi, SUPPLIER, SUPPLIERS, WOMEN } from './mock-api.ts';

// Избранное (этап 3.6, PLAN §2.2): пусто [9295], товары [9321], поставщики [9322]; «Найти
// в избранном», сортировка [9320], поставщики — только с доступом (решение 5).

const favoritesPane = '[data-tab-pane="favorites"]';
const cards = `${favoritesPane} article`;
const navFavorites = (page: import('@playwright/test').Page) =>
  page.locator('nav').getByRole('button', { name: 'Избранное' });

const [first, second] = LIST;
if (!first || !second) throw new Error('мало товаров в моке');

test('пусто [9295]: «В избранном пока пусто», табы 0 / 0', async ({ page }) => {
  await mockApi(page);
  await page.goto('/favorites');
  await expect(page.getByText('В избранном пока пусто')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Товары 0', selected: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Поставщики 0' })).toBeVisible();
  await expect(page.getByRole('searchbox', { name: 'Найти в избранном' })).toBeVisible();
});

test('сердца в каталоге → бейдж и «Товары 2»; поиск и сортировка в избранном [9321]', async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto(`/catalog/c/${WOMEN}/${BLOUSES}`);
  const hearts = page.locator('[data-tab-pane="catalog"]').getByRole('button', {
    name: 'В избранное',
  });
  await hearts.nth(0).click();
  await hearts.nth(1).click();
  await expect(navFavorites(page)).toContainText('2');
  await expect.poll(() => calls).toContain(`PUT /api/v1/favorites/products/${second.id}`);

  await navFavorites(page).click();
  await expect(page).toHaveURL(/\/favorites$/);
  await expect(page.getByRole('tab', { name: 'Товары 2', selected: true })).toBeVisible();
  await expect(page.locator(cards)).toHaveCount(2);
  const filled = page
    .locator(favoritesPane)
    .getByRole('button', { name: 'В избранное', pressed: true });
  await expect(filled).toHaveCount(2);

  // «Найти в избранном» — запрос в адрес и на сервер.
  const search = page.getByRole('searchbox', { name: 'Найти в избранном' });
  await search.fill(second.title);
  await expect(page).toHaveURL(/\/favorites\?q=/);
  await expect(page.locator(cards)).toHaveCount(1);
  await expect(page.locator(cards)).toContainText(second.title);
  expect(calls).toContain(
    `GET /api/v1/favorites/products?${new URLSearchParams({ q: second.title, sort: 'new' })}`,
  );
  await search.fill('');
  await expect(page.locator(cards)).toHaveCount(2);

  // Сортировка — шторка [9320]. «Новинки» — последний добавленный сначала, «Дороже» — первый
  // (он дороже).
  await expect(page.locator(cards).first()).toContainText(second.title);
  await page.locator(favoritesPane).getByRole('button', { name: 'Сортировка' }).click();
  await expect(page).toHaveURL(/\/favorites\?sheet=sort$/);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByRole('radio', { name: 'Новинки' })).toBeChecked();
  await sheet.getByText('Дороже').click();
  await expect(page).toHaveURL(/\/favorites\?sort=price_desc$/);
  await expect(page.locator(cards).first()).toContainText(first.title);
});

test('снятое сердце: карточка на месте до ухода с таба, потом её нет', async ({ page }) => {
  const calls = await mockApi(page, { favorites: { products: [first.id, second.id] } });
  await page.goto('/favorites');
  await expect(page.locator(cards)).toHaveCount(2);
  const heart = page.locator(cards).first().getByRole('button', { name: 'В избранное' });
  await heart.click();
  await expect(heart).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('tab', { name: 'Товары 1', selected: true })).toBeVisible();
  await expect(navFavorites(page)).toContainText('1');
  await expect.poll(() => calls).toContain(`DELETE /api/v1/favorites/products/${first.id}`);
  await expect(page.locator(cards)).toHaveCount(2);

  await page.getByRole('button', { name: 'Каталог', exact: true }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await navFavorites(page).click();
  await expect(page).toHaveURL(/\/favorites$/);
  await expect(page.locator(cards)).toHaveCount(1);
  await expect(page.locator(cards)).not.toContainText(first.title);
});

test('поставщики [9322]: таб, строка → страница в стеке избранного, «назад» — тот же таб', async ({
  page,
}) => {
  const other = SUPPLIERS[1];
  if (!other) throw new Error('мало поставщиков в моке');
  const calls = await mockApi(page, { favorites: { suppliers: [SUPPLIER.id, other.id] } });
  await page.goto('/favorites');
  await page.getByRole('tab', { name: 'Поставщики 2' }).click();
  await expect(page).toHaveURL(/\/favorites\?kind=suppliers$/);
  await expect(page.getByRole('tab', { name: 'Поставщики 2', selected: true })).toBeVisible();
  // Сортировки у поставщиков нет [9322].
  await expect(page.locator(favoritesPane).getByRole('button', { name: 'Сортировка' })).toHaveCount(
    0,
  );
  const rows = page.locator(`${favoritesPane} li[data-index]`);
  await expect(rows).toHaveCount(2);
  expect(calls).toContain('GET /api/v1/favorites/suppliers');

  await page.getByRole('button', { name: SUPPLIER.name }).click();
  await expect(page).toHaveURL(new RegExp(`/favorites/s/${SUPPLIER.id}$`));
  await expect(page.getByRole('heading', { name: SUPPLIER.name, level: 1 })).toBeVisible();
  // Стек — в табе «Избранное»: кнопка «Избранное» на странице поставщика нажата.
  await expect(
    page.locator(favoritesPane).getByRole('button', { name: 'Избранное', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');

  // Экран поставщика на месте списка: иначе «назад» успевает раньше, чем список размонтирован.
  await expect(rows).toHaveCount(0);
  await page.locator(favoritesPane).getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(/\/favorites\?kind=suppliers$/);
  await expect(page.getByRole('tab', { name: 'Поставщики 2', selected: true })).toBeVisible();
  await expect(rows).toHaveCount(2);
});

test('без доступа: товары есть, у поставщиков — карточка подписки и шторка оплаты', async ({
  page,
}) => {
  const calls = await mockApi(page, {
    access: 'inactive',
    favorites: { products: [first.id], suppliers: [SUPPLIER.id] },
  });
  await page.goto('/favorites');
  await expect(page.locator(cards)).toHaveCount(1);
  // Без доступа сервер поставщиков не отдаёт: счётчик 0, бейдж — только товары.
  await expect(navFavorites(page)).toContainText('1');
  await page.getByRole('tab', { name: 'Поставщики 0' }).click();
  await expect(
    page.getByRole('heading', { name: 'Поставщики доступны по подписке' }),
  ).toBeVisible();
  expect(calls.some((call) => call.startsWith('GET /api/v1/favorites/suppliers'))).toBe(false);

  await page.getByRole('button', { name: 'Оформить подписку' }).click();
  await expect(page).toHaveURL(/\/favorites\?kind=suppliers&sheet=payment$/);
  await expect(page.getByRole('dialog')).toBeVisible();
});
