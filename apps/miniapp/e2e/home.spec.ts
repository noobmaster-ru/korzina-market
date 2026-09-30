import { expect, test } from '@playwright/test';
import { FAQ, FOUND, HOT, mockApi, SUPPLIERS, TILES } from './mock-api.ts';

// Главная (этапы 3.2, 6.5, PLAN §2.2): [9294] с доступом, [9326] без доступа, [9325] свёрнутый
// хедер, [9319] поиск на месте; блоки под карточкой — «ТОП товары недели» [9451], плитки,
// «ТОП поставщики недели» [9453], FAQ [9454].

const homeScreen = '[data-tab-pane="home"] [data-tab-screen]';

test('с доступом — «ВАЖНО!» и блоки: ТОП товары, плитки, ТОП поставщики, FAQ', async ({ page }) => {
  const calls = await mockApi(page, { access: 'trial' });
  await page.goto('/home');
  await expect(page.getByText('ВАЖНО!')).toBeVisible();
  const home = page.locator('[data-tab-pane="home"]');
  await expect(home.getByRole('heading', { name: 'ТОП товары недели' })).toBeAttached();
  await expect(home.getByText(HOT[0]?.title ?? '', { exact: true })).toBeAttached();
  for (const tile of TILES) {
    await expect(home.getByRole('button', { name: tile.title, exact: true })).toBeAttached();
  }
  await expect(home.getByRole('heading', { name: 'ТОП поставщики недели' })).toBeAttached();
  for (const supplier of SUPPLIERS.slice(0, 3)) {
    await expect(home.getByText(supplier.name, { exact: true })).toBeAttached();
  }
  await expect(home.getByText(SUPPLIERS[3]?.name ?? '', { exact: true })).toHaveCount(0);
  await expect(home.getByRole('heading', { name: 'FAQ Ответы на вопросы' })).toBeAttached();
  await expect(
    home.getByRole('button', { name: FAQ.items[0]?.question, exact: true }),
  ).toBeAttached();
  expect(calls).toContain('GET /api/v1/suppliers/top');
});

test('без доступа — «Оформить подписку», блоки; в «ТОП поставщиках» карточка подписки [9326, 9453]', async ({
  page,
}) => {
  const calls = await mockApi(page, { access: 'inactive' });
  await page.goto('/home');
  const home = page.locator('[data-tab-pane="home"]');
  await expect(home.getByRole('button', { name: 'Оформить подписку' }).first()).toBeVisible();
  await expect(home.getByText(HOT[0]?.title ?? '', { exact: true })).toBeAttached();
  await expect(home.getByRole('button', { name: TILES[0]?.title, exact: true })).toBeAttached();
  await expect(home.getByText('Поставщики доступны по подписке')).toBeAttached();
  await expect(home.getByText(SUPPLIERS[0]?.name ?? '', { exact: true })).toHaveCount(0);
  expect(calls).not.toContain('GET /api/v1/suppliers/top');

  await home.getByRole('button', { name: 'Оформить подписку' }).first().click();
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

test('шеврон «ТОП товары недели» — «Горячие предложения» [9455], «назад» — на главную', async ({
  page,
}) => {
  const calls = await mockApi(page, { access: 'trial' });
  await page.goto('/home');
  const home = page.locator('[data-tab-pane="home"]');
  await home.getByRole('button', { name: 'ТОП товары недели' }).click();
  await expect(page).toHaveURL(/\/home\/hot$/);
  await expect(home.getByRole('heading', { name: 'Горячие предложения', level: 1 })).toBeVisible();
  await expect(home.locator('article')).toHaveCount(HOT.length);
  expect(calls).toContain('GET /api/v1/hot/list?sort=new');
  await home.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(home.getByRole('button', { name: 'ТОП поставщики недели' })).toBeAttached();
  await home.getByRole('button', { name: 'ТОП поставщики недели' }).click();
  await expect(page).toHaveURL(/\/home\/suppliers$/);
});
