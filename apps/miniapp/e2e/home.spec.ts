import { expect, test } from '@playwright/test';
import { FOUND, HOT, mockApi, TILES } from './mock-api.ts';

// Главная (этап 3.2, PLAN §2.2): [9294] с доступом, [9326] без доступа, [9325] свёрнутый
// хедер, [9319] поиск на месте.

const homeScreen = '[data-tab-pane="home"] [data-tab-screen]';

test('с доступом — «ВАЖНО!» и плитки [9294]', async ({ page }) => {
  const calls = await mockApi(page, { access: 'trial' });
  await page.goto('/home');
  await expect(page.getByText('ВАЖНО!')).toBeVisible();
  for (const tile of TILES) {
    await expect(page.getByRole('button', { name: tile.title, exact: true })).toBeAttached();
  }
  expect(calls).not.toContain('GET /api/v1/hot/products');
});

test('без доступа — «Оформить подписку», «Горячие предложения», плитки без замка [9326]', async ({
  page,
}) => {
  await mockApi(page, { access: 'inactive' });
  await page.goto('/home');
  await expect(page.getByRole('button', { name: 'Оформить подписку' })).toBeVisible();
  await expect(page.getByText(HOT[0]?.title ?? '', { exact: true })).toBeAttached();
  await expect(page.getByRole('button', { name: TILES[0]?.title, exact: true })).toBeAttached();

  await page.getByRole('button', { name: 'Оформить подписку' }).click();
  await expect(page).toHaveURL(/\/home\?sheet=payment$/);
  // Шторка оплаты (этап 3.8, заглушка до 5.5): тариф из данных старта.
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText(/499\s₽/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(/\/home$/);
});

test('хедер сворачивается: полоса поиска закреплена сверху [9325]', async ({ page }) => {
  await mockApi(page, { access: 'inactive' });
  await page.goto('/home');
  const header = page.locator('[data-tab-pane="home"] header');
  await expect(header).toHaveAttribute('data-state', 'expanded');

  await page.locator(homeScreen).evaluate((element) => {
    element.scrollTop = 400;
  });
  await expect(header).toHaveAttribute('data-state', 'collapsed');
  // Хедер sticky с top −51,33: строка с логотипом ушла, поиск — на 13,67 (§12.5).
  await expect.poll(async () => (await header.boundingBox())?.y).toBeCloseTo(-51.33, 0);
  await expect(page.getByPlaceholder('Поиск')).toBeInViewport();
});

test('поиск на месте: ввод → ?q= и выдача вместо карточек [9319]', async ({ page }) => {
  await mockApi(page, { access: 'trial' });
  await page.goto('/home');
  await page.getByPlaceholder('Поиск').fill('Штаны');
  await expect(page).toHaveURL(/\/home\?q=/);
  await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeVisible();
  await expect(page.getByText('ВАЖНО!')).toBeHidden();

  await page.getByPlaceholder('Поиск').fill('');
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByText('ВАЖНО!')).toBeVisible();
});

test('сердце на карточке: бейдж нав-бара +1 сразу', async ({ page }) => {
  const calls = await mockApi(page, { access: 'trial' });
  await page.goto('/home?q=Штаны');
  const first = FOUND[0];
  if (!first) throw new Error('пустая выдача');
  await page.getByRole('button', { name: 'В избранное' }).first().click();
  await expect(page.getByRole('button', { name: 'В избранное' }).first()).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.locator('nav').getByText('1', { exact: true })).toBeVisible();
  await expect.poll(() => calls).toContain(`PUT /api/v1/favorites/products/${first.id}`);
});
