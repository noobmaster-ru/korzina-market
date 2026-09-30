import { expect, type Page, test } from '@playwright/test';
import { mockApi } from './mock-api.ts';

// Шторка оплаты (PLAN §6.2 «Шторка оплаты», §8.3 п. 1 и 3, §8.4 п. 1; этап 5.5): форма для чека,
// ссылка на оплату картой во внешнем браузере, окно счёта Stars; после оплаты доступ приходит с
// повторным bootstrap. Клиент Telegram — dev-мок (src/platform/dev-env.ts): ссылки он открывает
// через window.open (перехватываем), окно счёта закрывает с исходом из sessionStorage.

async function captureOpenedLinks(page: Page) {
  await page.addInitScript(() => {
    window.open = ((url?: string | URL) => {
      (window as unknown as { opened: string[] }).opened ??= [];
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    }) as typeof window.open;
  });
}

const opened = (page: Page) =>
  page.evaluate(() => (window as unknown as { opened?: string[] }).opened ?? []);

/** Вернулись в приложение из браузера: страница снова видима. */
const returnToApp = (page: Page) =>
  page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));

test('карта: форма для чека, ссылка во внешнем браузере; вернулись — доступ открыт', async ({
  page,
}) => {
  await captureOpenedLinks(page);
  const calls = await mockApi(page, { access: 'inactive', paysSuccessfully: true });
  await page.goto('/home');
  // Карточка подписки сверху [9326]; вторая такая кнопка — в блоке «ТОП поставщики недели» [9453].
  await page
    .locator('section', { hasText: 'Вы находитесь в пробной версии' })
    .getByRole('button', { name: 'Оформить подписку' })
    .click();
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();

  const card = sheet.locator('[data-method="card"]');
  await expect(card).toBeDisabled();
  await sheet.getByRole('textbox').fill('buyer@example.com');
  // Галочки — квадрат слева в подписи (сам input скрыт, клик принимает label).
  for (const index of [0, 1]) {
    await sheet
      .locator('label')
      .filter({ has: page.getByRole('checkbox') })
      .nth(index)
      .click({
        position: { x: 8, y: 8 },
      });
    await expect(sheet.getByRole('checkbox').nth(index)).toBeChecked();
  }
  await card.click();

  await expect
    .poll(() => opened(page))
    .toEqual([new URL('/pay/checkout?t=e2e-token', page.url()).href]);
  expect(calls).toContain('POST /api/v1/billing/checkout-data');
  expect(calls).toContain('POST /api/v1/billing/checkout');

  await returnToApp(page);
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByText('ВАЖНО!')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Оформить подписку' })).toBeHidden();
});

test('звёзды: счёт и окно оплаты Telegram; оплачено — доступ открыт без перезапуска', async ({
  page,
}) => {
  await page.addInitScript(() => sessionStorage.setItem('tema:dev-invoice-status', 'paid'));
  const calls = await mockApi(page, { access: 'inactive', paysSuccessfully: true });
  await page.goto('/home?sheet=payment');
  const sheet = page.getByRole('dialog');
  await sheet.locator('[data-method="stars"]').click();
  // Worker применяет оплату за секунды: шторка опрашивает bootstrap, пока не появится доступ.
  await expect(sheet).toBeHidden({ timeout: 10_000 });
  await expect(page.getByText('ВАЖНО!')).toBeVisible();
  expect(calls).toContain('POST /api/v1/billing/stars/invoice');
});

test('ссылки на оферту и политику — во внешнем браузере, на домене лендинга', async ({ page }) => {
  await captureOpenedLinks(page);
  await mockApi(page, { access: 'inactive' });
  await page.goto('/home?sheet=payment');
  const sheet = page.getByRole('dialog');
  await sheet.getByRole('link', { name: 'публичной оферты' }).click();
  const landing = new URL(page.url()).host.replace(/^app\./, '');
  await expect
    .poll(() => opened(page))
    .toContain(`${new URL(page.url()).protocol}//${landing}/offer`);
  // Галочку ссылка не ставит.
  await expect(sheet.getByRole('checkbox').nth(0)).not.toBeChecked();
});
