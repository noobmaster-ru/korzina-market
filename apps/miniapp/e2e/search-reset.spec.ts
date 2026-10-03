import { expect, test } from '@playwright/test';
import { mockApi, uuid } from './mock-api.ts';

for (const source of [
  {
    path: 'wb-product',
    endpoint: 'by-link',
    placeholder: 'Ссылка или артикул WB',
    input: 'https://www.wildberries.ru/catalog/103366108/detail.aspx?utm_source=long-fixture',
  },
  {
    path: 'wb-basket',
    endpoint: 'by-basket',
    placeholder: 'Ссылка на корзину WB',
    input: 'https://www.wildberries.ru/basket?shareId=long-shared-fixture',
  },
]) {
  test(`${source.path}: крестик во время POST не принимает поздний ответ`, async ({
    page,
  }, testInfo) => {
    await mockApi(page);
    let release = () => {},
      finish = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let started = false;
    await page.route(
      `**/api/v1/search/${source.endpoint}`,
      async (route) => {
        started = true;
        await gate;
        try {
          await route.fulfill({
            status: 202,
            json: {
              status: 'pending',
              search_id: uuid(777),
              phase: 'fetching',
              retry_after_ms: 2000,
            },
          });
        } catch {
          // Browser fetch уже отменён очисткой; старый ответ не обязан получить доставку.
        } finally {
          finish();
        }
      },
      { times: 1 },
    );
    await page.goto(`/catalog/${source.path}`);
    const input = page.getByPlaceholder(source.placeholder);
    await input.fill(source.input);
    await expect(input).toHaveCSS('caret-color', 'rgb(0, 0, 0)');
    await page.screenshot({ path: testInfo.outputPath('long-search.png'), caret: 'initial' });
    await input.press('Enter');
    await expect.poll(() => started).toBe(true);
    await page.getByRole('button', { name: 'Очистить поиск' }).click();
    release();
    await finished;
    await expect(input).toHaveValue('');
    await expect(input).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`/catalog/${source.path}$`));
    await expect(page.getByText('Как пользоваться', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Очистить поиск' })).toHaveCount(0);
  });
}

test('бренд Корзина — заголовок вкладки и видимый логотип главной', async ({ page }, testInfo) => {
  await mockApi(page);
  await page.goto('/home');
  await expect(page).toHaveTitle('Корзина');
  await expect(page.getByText('Корзина', { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('korzina-home.png') });
});
