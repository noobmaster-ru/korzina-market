import { expect, test } from '@playwright/test';
import { LIST, mockApi, SUPPLIER, SUPPLIERS, WOMEN } from './mock-api.ts';

// Поставщики (этап 3.5, PLAN §2.2): список [9314, 9316] — виртуализирован (§5.1) и грузится
// страницами по 30, фильтр по категориям [9315], страница поставщика [9317] с контактами [9303],
// закрытые разделы без доступа (решение 5).

const catalogScreen = '[data-tab-pane="catalog"] [data-tab-screen]';
const rows = `${catalogScreen} li[data-index]`;
const last = SUPPLIERS.at(-1);

test('плитка «Поставщики» → список: виртуализация и подгрузка второй страницы', async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto('/catalog');
  await page.getByRole('button', { name: 'Поставщики', exact: true }).click();
  await expect(page).toHaveURL(/\/catalog\/suppliers$/);
  await expect(page.getByRole('heading', { name: 'Поставщики', level: 1 })).toBeVisible();
  await expect(page.getByText('Все категории')).toBeVisible();
  await expect(page.getByText(SUPPLIER.name)).toBeVisible();
  // В DOM — только видимые строки и запас, а не вся страница из 30.
  const rendered = await page.locator(rows).count();
  expect(rendered).toBeGreaterThan(4);
  expect(rendered).toBeLessThan(20);

  // До конца списка: вторая страница по курсору, последний поставщик на экране.
  const screen = page.locator(catalogScreen);
  await expect(async () => {
    await screen.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await expect(page.getByText(last?.name ?? '', { exact: true })).toBeVisible({ timeout: 500 });
  }).toPass();
  expect(calls).toContain('GET /api/v1/suppliers?cursor=30');
  expect(await page.locator(rows).count()).toBeLessThan(20);
  await expect(page.getByText(SUPPLIER.name)).toHaveCount(0);
});

test('фильтр [9315]: чипы — выбор в шторке, «Применить» фильтрует список', async ({ page }) => {
  const calls = await mockApi(page);
  await page.goto('/catalog/suppliers');
  await expect(page.getByText(SUPPLIERS[6]?.name ?? '', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Фильтры' }).click();
  await expect(page).toHaveURL(/\/catalog\/suppliers\?sheet=filter$/);
  const sheet = page.getByRole('dialog', { name: 'Категории' });
  await expect(sheet.getByText('Можно выбрать несколько')).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Сбросить' })).toBeDisabled();
  await sheet.getByRole('button', { name: 'Женщинам' }).click();
  await expect(sheet.getByRole('button', { name: 'Женщинам' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  // До «Применить» список прежний.
  await expect(page).toHaveURL(/\/catalog\/suppliers\?sheet=filter$/);
  expect(calls).not.toContain(`GET /api/v1/suppliers?categories=${WOMEN}`);

  await sheet.getByRole('button', { name: 'Применить' }).click();
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/catalog/suppliers\\?categories=${WOMEN}$`));
  await expect.poll(() => calls).toContain(`GET /api/v1/suppliers?categories=${WOMEN}`);
  await expect(page.locator(`${catalogScreen} h2`)).toHaveText('Женщинам');
  await expect(page.locator(rows)).toHaveCount(5);
  await expect(page.getByText(SUPPLIERS[6]?.name ?? '', { exact: true })).toHaveCount(0);
});

test('фильтр: закрыли без «Применить» — напоминание, его «Применить» применяет выбор', async ({
  page,
}) => {
  await mockApi(page);
  await page.goto('/catalog/suppliers');
  await page.getByRole('button', { name: 'Фильтры' }).click();
  const sheet = page.getByRole('dialog', { name: 'Категории' });
  await sheet.getByRole('button', { name: 'Женщинам' }).click();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/catalog\/suppliers$/);

  const reminder = page.getByRole('status');
  await expect(reminder).toContainText('Фильтр не применён');
  await reminder.getByRole('button', { name: 'Применить' }).click();
  await expect(reminder).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`/catalog/suppliers\\?categories=${WOMEN}$`));
  await expect(page.locator(rows)).toHaveCount(5);
});

test('поставщик [9317]: из списка, контакты [9303], «назад» — список на той же прокрутке', async ({
  page,
}) => {
  const calls = await mockApi(page);
  await page.goto('/catalog/suppliers');
  const target = SUPPLIERS[12];
  await expect(page.getByText(SUPPLIER.name)).toBeVisible();
  const screen = page.locator(catalogScreen);
  await screen.evaluate((element) => {
    element.scrollTop = 800;
  });
  await expect(page.getByText(target?.name ?? '', { exact: true })).toBeVisible();
  const scrolled = await screen.evaluate((element) => element.scrollTop);
  expect(scrolled).toBe(800);

  await page.getByRole('button', { name: target?.name ?? '' }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/s/${target?.id}$`));
  await expect(page.getByRole('heading', { name: target?.name ?? '', level: 1 })).toBeVisible();
  await expect(page.getByText(LIST[0]?.title ?? '', { exact: true })).toBeVisible();
  expect(calls).toContain(`GET /api/v1/suppliers/${target?.id}`);
  expect(calls).toContain(`GET /api/v1/suppliers/${target?.id}/products`);

  // Экран поставщика на месте списка: иначе «назад» успевает раньше, чем список размонтирован.
  await expect(page.locator(rows)).toHaveCount(0);
  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(/\/catalog\/suppliers$/);
  await expect.poll(() => screen.evaluate((element) => element.scrollTop)).toBe(800);
  await expect(page.getByText(target?.name ?? '', { exact: true })).toBeVisible();
});

test('страница поставщика: контакты — шторка и переход в Telegram', async ({ page }) => {
  await page.addInitScript(() => {
    window.open = ((url?: string | URL) => {
      (window as unknown as { opened: string[] }).opened ??= [];
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  const calls = await mockApi(page);
  await page.goto(`/catalog/s/${SUPPLIER.id}`);
  await expect(page.getByRole('heading', { name: SUPPLIER.name, level: 1 })).toBeVisible();
  await page.getByRole('button', { name: 'Контакты поставщика' }).click();
  await expect(page).toHaveURL(/\?sheet=contacts$/);
  const sheet = page.getByRole('dialog', { name: 'Контакты поставщика' });
  await sheet.getByRole('button', { name: /telegram/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { opened?: string[] }).opened))
    .toEqual(['https://t.me/saladin113']);
  expect(calls).toContain(`POST /api/v1/suppliers/${SUPPLIER.id}/contacts`);

  // «Избранное» — переключатель, запрос PUT; бейдж нав-бара — товары + поставщики.
  await page.keyboard.press('Escape');
  const favorite = page
    .locator('[data-tab-pane="catalog"]')
    .getByRole('button', { name: 'Избранное', exact: true });
  await favorite.click();
  await expect(favorite).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('nav').getByRole('button', { name: 'Избранное' })).toContainText('1');
  await expect.poll(() => calls).toContain(`PUT /api/v1/favorites/suppliers/${SUPPLIER.id}`);
});

test('без доступа: плитка ведёт к карточке подписки, её кнопка открывает оплату', async ({
  page,
}) => {
  const calls = await mockApi(page, { access: 'inactive' });
  await page.goto('/home');
  await page.getByRole('button', { name: 'Поставщики', exact: true }).click();
  await expect(page).toHaveURL(/\/home\/suppliers$/);
  await expect(
    page.getByRole('heading', { name: 'Поставщики доступны по подписке' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Фильтры' })).toHaveCount(0);
  expect(calls.some((call) => call.startsWith('GET /api/v1/suppliers'))).toBe(false);

  await page.getByRole('button', { name: 'Оформить подписку' }).click();
  await expect(page).toHaveURL(/\/home\/suppliers\?sheet=payment$/);
  await expect(page.getByRole('dialog')).toBeVisible();
});
