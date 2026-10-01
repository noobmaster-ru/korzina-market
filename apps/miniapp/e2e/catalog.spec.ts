import { expect, test } from '@playwright/test';
import { BLOUSES, FOUND, LIST, mockApi, PROMO, WOMEN } from './mock-api.ts';

// Каталог (этап 3.3, PLAN §2.2): плитки [9297], категория [9299], список [9300] со шторкой
// сортировки [9320], «Акции» [9318], поиск на месте и «назад» в стеке таба.

const catalogScreen = '[data-tab-pane="catalog"] [data-tab-screen]';
const last = LIST.at(-1);

test('каталог → категория → подкатегория → список [9297, 9299, 9300]', async ({ page }) => {
  await mockApi(page);
  await page.goto('/catalog');
  const icon = page.getByRole('button', { name: 'Новый Год', exact: true }).locator('img');
  await expect(icon).toHaveAttribute('src', '/catalog-icons/tree-tile.svg');
  await expect
    .poll(() => icon.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Женщинам', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}$`));
  await expect(page.getByRole('heading', { name: 'Женщинам' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Все товары' })).toBeVisible();

  // «Все товары» — заголовок списка — название категории [9464].
  await page.getByRole('button', { name: 'Все товары' }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}/${WOMEN}$`));
  await expect(page.locator(`${catalogScreen} h1`)).toHaveText('Женщинам');
  await expect(page.getByText(LIST[0]?.title ?? '', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}$`));

  await page.getByRole('button', { name: 'Блузки и рубашки' }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}/${BLOUSES}$`));
  await expect(page.getByRole('heading', { name: 'Блузки и рубашки' })).toBeVisible();
  await expect(page.getByText(LIST[0]?.title ?? '', { exact: true })).toBeVisible();
  // Сетка на всю длину: подгрузка и прокрутка — внутри скролла таба.
  await expect(page.getByText(last?.title ?? '', { exact: true })).toBeAttached();
});

test('сортировка: шторка [9320] — выбор меняет порядок и закрывает шторку', async ({ page }) => {
  await mockApi(page);
  await page.goto(`/catalog/c/${WOMEN}/${BLOUSES}`);
  const firstCard = page.locator(`${catalogScreen} article`).first();
  await expect(firstCard).toContainText(LIST[0]?.title ?? '');

  await page.getByRole('button', { name: 'Сортировка' }).click();
  await expect(page).toHaveURL(/\?sheet=sort$/);
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Какие товары показать сначала')).toBeVisible();
  await expect(sheet.getByRole('radio', { name: 'Новинки' })).toBeChecked();

  await sheet.getByText('Дешевле').click();
  await expect(page).toHaveURL(/\?sort=price_asc$/);
  await expect(sheet).toBeHidden();
  await expect(firstCard).toContainText(last?.title ?? '');
});

test('«Акции» с главной [9318]: скидки и старая цена, «назад» — на главную', async ({ page }) => {
  await mockApi(page, { access: 'trial' });
  await page.goto('/home');
  await page.getByRole('button', { name: 'Акции', exact: true }).click();
  await expect(page).toHaveURL(/\/home\/promo$/);
  await expect(page.getByRole('heading', { name: 'Акции' })).toBeVisible();
  await expect(page.getByText('-33%').first()).toBeVisible();
  await expect(page.getByText('1 500 ₽').first()).toBeVisible();

  // На странице товара — только текущая цена: старая — лишь в «Акциях» (§19 п. 32).
  await page.getByText(PROMO[0]?.title ?? '', { exact: true }).click();
  await expect(page).toHaveURL(/\/home\/p\//);
  await expect(page.locator('[data-tab-pane="home"] [data-tab-screen]').last()).toContainText(
    '999 ₽',
  );
  await expect(page.getByText('1 500 ₽')).toHaveCount(0);
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(/\/home\/promo$/);

  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByText('ВАЖНО!')).toBeVisible();
});

test('поиск в каталоге на месте (§19 п. 38): ?q= и выдача вместо плиток', async ({ page }) => {
  await mockApi(page);
  await page.goto('/catalog');
  await page.getByPlaceholder('Поиск').fill('Штаны');
  await expect(page).toHaveURL(/\/catalog\?q=/);
  await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Женщинам', exact: true })).toBeHidden();

  await page.getByPlaceholder('Поиск').fill('');
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole('button', { name: 'Женщинам', exact: true })).toBeVisible();
});

test('«назад» после переключения табов — к предыдущему экрану этого таба', async ({ page }) => {
  await mockApi(page);
  await page.goto('/catalog');
  await page.getByRole('button', { name: 'Женщинам', exact: true }).click();
  await page.getByRole('button', { name: 'Блузки и рубашки' }).click();
  await expect(page.getByRole('heading', { name: 'Блузки и рубашки' })).toBeVisible();

  await page.getByRole('button', { name: 'Главная', exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole('button', { name: 'Каталог', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}/${BLOUSES}$`));

  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}$`));
  await expect(page.getByRole('heading', { name: 'Женщинам' })).toBeVisible();
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(/\/catalog$/);
});

test('«назад» из товара — список на той же прокрутке', async ({ page }) => {
  await mockApi(page);
  await page.goto(`/catalog/c/${WOMEN}/${BLOUSES}`);
  await expect(page.getByText(last?.title ?? '', { exact: true })).toBeAttached();
  const screen = page.locator(catalogScreen);
  await screen.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const bottom = await screen.evaluate((element) => element.scrollTop);
  expect(bottom).toBeGreaterThan(0);

  await page.locator(`a[href="/catalog/p/${last?.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/p/${last?.id}$`));
  // Экран товара на месте списка: иначе «назад» успевает раньше, чем список размонтирован.
  await expect(page.locator(`${catalogScreen} article`)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}/${BLOUSES}$`));
  await expect.poll(() => page.locator(catalogScreen).evaluate((el) => el.scrollTop)).toBe(bottom);
});
