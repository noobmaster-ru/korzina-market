import { expect, test } from '@playwright/test';
import { BLOUSES, LIST, mockApi, SUPPLIER, WOMEN } from './mock-api.ts';

// Товар (этап 3.4, PLAN §2.2): страница [9301, 9302], шторка контактов [9303] и переход
// в чат поставщика через модуль platform (openTelegramLink, §5.2), закрытые разделы без доступа.

const first = LIST[0];

test('из списка — товар: галерея, цена, описание, поставщик [9301, 9302]', async ({ page }) => {
  await mockApi(page);
  await page.goto(`/catalog/c/${WOMEN}/${BLOUSES}`);
  await page.locator(`a[href="/catalog/p/${first?.id}"]`).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/p/${first?.id}$`));
  await expect(page.getByRole('heading', { name: first?.title ?? '' })).toBeVisible();
  await expect(page.getByRole('region', { name: first?.title ?? '' })).toBeVisible();
  await expect(page.getByText('Единый размер 48-50-52-54-56')).toBeAttached();
  await expect(page.getByText(SUPPLIER.name)).toBeAttached();

  await page.getByRole('button', { name: 'Назад' }).click();
  await expect(page).toHaveURL(new RegExp(`/catalog/c/${WOMEN}/${BLOUSES}$`));
});

test('контакты поставщика [9303]: шторка и переход в Telegram', async ({ page }) => {
  // Мок Telegram открывает t.me через window.open — перехватываем адрес.
  await page.addInitScript(() => {
    window.open = ((url?: string | URL) => {
      (window as unknown as { opened: string[] }).opened ??= [];
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
  const calls = await mockApi(page);
  await page.goto(`/catalog/p/${first?.id}`);
  await page.getByRole('button', { name: 'Контакты поставщика' }).click();
  await expect(page).toHaveURL(/\?sheet=contacts$/);
  const sheet = page.getByRole('dialog', { name: 'Контакты поставщика' });
  await expect(sheet.getByText(SUPPLIER.name)).toBeVisible();
  await sheet.getByRole('button', { name: /telegram/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { opened?: string[] }).opened))
    .toEqual(['https://t.me/saladin113']);
  expect(calls).toContain(`POST /api/v1/suppliers/${SUPPLIER.id}/contacts`);
});

test('без доступа — контакты и ассортимент открывают оплату (решение 5)', async ({ page }) => {
  const calls = await mockApi(page, { access: 'inactive' });
  await page.goto(`/catalog/p/${first?.id}`);
  await page.getByRole('button', { name: 'Контакты поставщика' }).click();
  await expect(page).toHaveURL(/\?sheet=payment$/);
  expect(calls).not.toContain(`POST /api/v1/suppliers/${SUPPLIER.id}/contacts`);
});
