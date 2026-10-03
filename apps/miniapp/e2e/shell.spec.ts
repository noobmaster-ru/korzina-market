import { expect, test } from '@playwright/test';
import { FOUND, mockApi } from './mock-api.ts';

// Каркас (этап 3.1, PLAN §5.1): табы живут в <Activity>, прокрутка экранов сохраняется.
// В happy-dom этого не проверить — нет раскладки и прокрутки.

const homeScreen = '[data-tab-pane="home"] [data-tab-screen]';

for (const { tab, label, start } of [
  { tab: 'home', label: 'Главная', start: '/home?q=Штаны' },
  { tab: 'catalog', label: 'Каталог', start: '/catalog/wb-product' },
  {
    tab: 'favorites',
    label: 'Избранное',
    start: '/favorites?kind=suppliers&q=Штаны&sort=price_desc',
  },
  { tab: 'profile', label: 'Профиль', start: '/profile/settings' },
]) {
  test(`повторное нажатие «${label}» сбрасывает экран и параметры; работает и в корне`, async ({
    page,
  }) => {
    await mockApi(page);
    await page.goto(start);
    const screen = page.locator(`[data-tab-pane="${tab}"] [data-tab-screen]`);
    await expect(screen).toBeVisible();
    const input = screen.getByRole('searchbox');
    if (await input.count()) await input.fill('несохранённый ввод');
    const menu = page.getByRole('button', { name: label, exact: true });
    await menu.click();
    await expect(page).toHaveURL(new RegExp(`/${tab}$`));
    await expect(screen).toBeVisible();
    if (await input.count()) await expect(input).toHaveValue('');
    await screen.evaluate((element) => {
      element.scrollTop = 400;
    });
    await menu.click();
    await expect.poll(() => screen.evaluate((element) => element.scrollTop)).toBe(0);
    if (await input.count()) await expect(input).toHaveValue('');
  });
}

test('повторный тап в корне сбрасывает локальный незапущенный артикул', async ({ page }) => {
  await mockApi(page);
  await page.goto('/home');
  const input = page.getByPlaceholder('Поиск');
  await input.fill('103366108');
  await expect(page).toHaveURL(/\/home$/);
  await page.getByRole('button', { name: 'Главная', exact: true }).click();
  await expect(input).toHaveValue('');
});

test('возврат на таб — прокрутка экрана на месте', async ({ page }) => {
  await mockApi(page);
  await page.goto('/home?q=Штаны');
  await expect(page.getByText(FOUND.at(-1)?.title ?? '', { exact: true })).toBeAttached();
  const screen = page.locator(homeScreen);
  await screen.evaluate((element) => {
    element.scrollTop = 500;
  });

  await page.getByRole('button', { name: 'Каталог', exact: true }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(screen).toBeHidden();

  await page.getByRole('button', { name: 'Главная', exact: true }).click();
  await expect(page).toHaveURL(/\/home\?q=/);
  await expect.poll(() => screen.evaluate((element) => element.scrollTop)).toBe(500);
});

test('«назад» из товара — список там же, где его оставили', async ({ page }) => {
  await mockApi(page);
  await page.goto('/home?q=Штаны');
  const last = FOUND.at(-1);
  if (!last) throw new Error('пустая выдача');
  await expect(page.getByText(last.title, { exact: true })).toBeAttached();
  const screen = page.locator(homeScreen);
  await screen.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const bottom = await screen.evaluate((element) => element.scrollTop);
  expect(bottom).toBeGreaterThan(0);

  await page.locator(`a[href="/home/p/${last.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/home/p/${last.id}$`));
  // Экран товара на месте списка: иначе «назад» успевает раньше, чем список размонтирован.
  await expect(page.locator(`${homeScreen} article`)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/home\?q=/);
  await expect.poll(() => page.locator(homeScreen).evaluate((el) => el.scrollTop)).toBe(bottom);
});

test('после ввода запроса «назад» из товара возвращает прокрутку выдачи', async ({ page }) => {
  // Ввод пишет ?q= заменой записи истории — у записи новый ключ, а экран тот же
  // (shell/tab-state.ts, `history`).
  await mockApi(page);
  await page.goto('/home');
  await page.getByPlaceholder('Поиск').fill('Штаны');
  await expect(page).toHaveURL(/\/home\?q=/);
  const last = FOUND.at(-1);
  if (!last) throw new Error('пустая выдача');
  await expect(page.getByText(last.title, { exact: true })).toBeAttached();
  const screen = page.locator(homeScreen);
  await screen.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const bottom = await screen.evaluate((element) => element.scrollTop);
  expect(bottom).toBeGreaterThan(0);

  await page.locator(`a[href="/home/p/${last.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/home/p/${last.id}$`));
  // Экран товара на месте списка: иначе «назад» успевает раньше, чем список размонтирован.
  await expect(page.locator(`${homeScreen} article`)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/home\?q=/);
  await expect.poll(() => page.locator(homeScreen).evaluate((el) => el.scrollTop)).toBe(bottom);
});

test('новый переход на тот же путь — экран сверху', async ({ page }) => {
  await mockApi(page);
  await page.goto('/home?q=Штаны');
  await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeAttached();
  await page.locator(homeScreen).evaluate((element) => {
    element.scrollTop = 400;
  });
  const first = FOUND[0];
  if (!first) throw new Error('пустая выдача');
  // Переход вглубь и обратно по нав-бару: нажатие на активный таб ведёт к корню таба. Ждём
  // экран товара: пока переход не разрешён, активный экран таба — ещё корень.
  await page.locator(`a[href="/home/p/${first.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/home/p/${first.id}$`));
  await expect(page.locator(`${homeScreen} article`)).toHaveCount(0);
  await page.getByRole('button', { name: 'Главная', exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect.poll(() => page.locator(homeScreen).evaluate((el) => el.scrollTop)).toBe(0);
});
