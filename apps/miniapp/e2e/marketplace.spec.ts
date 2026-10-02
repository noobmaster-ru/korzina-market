import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import { FOUND, mockApi, uuid, WOMEN } from './mock-api.ts';

async function linkApi(
  page: Page,
  { empty = false, failed = false, delay = 0, wildberries = false } = {},
) {
  const calls = await mockApi(page, { access: 'inactive' });
  const inputs: string[] = [];
  let polls = 0,
    posts = 0;
  await page.route('**/api/v1/search/by-link**', async (route) => {
    const req = route.request(),
      _url = new URL(req.url());
    if (req.method() === 'POST') {
      posts++;
      inputs.push(req.postDataJSON().url);
      await route.fulfill({
        status: 202,
        json: { status: 'pending', search_id: uuid(777), phase: 'fetching', retry_after_ms: 2000 },
      });
      return;
    }
    polls++;
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    if (failed) {
      await route.fulfill({ json: { status: 'failed', code: 'source_unavailable' } });
      return;
    }
    if (polls === 1) {
      await route.fulfill({
        json: { status: 'pending', search_id: uuid(777), phase: 'matching', retry_after_ms: 2000 },
      });
      return;
    }
    await route.fulfill({
      json: {
        status: 'ready',
        search_id: uuid(777),
        source: wildberries
          ? {
              marketplace: 'wildberries',
              product_id: '103366108',
              canonical_url: 'https://www.wildberries.ru/catalog/103366108/detail.aspx',
              title: 'Джемпер из Wildberries',
            }
          : {
              marketplace: 'ozon',
              product_id: '1599981568',
              canonical_url: 'https://www.ozon.ru/product/plate-1599981568/',
              title: 'Платье из Ozon',
            },
        catalog_version: 1,
        items: empty ? [] : FOUND,
        next_cursor: null,
      },
    });
  });
  return { calls, inputs, posts: () => posts, polls: () => polls };
}
async function paste(page: Page, text: string) {
  await page.getByPlaceholder('Поиск', { exact: true }).evaluate((input, text) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', text);
    input.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }),
    );
  }, text);
}
test('длинная вставка, источник, наши карточки и товар без доступа; URL не уходит в q', async ({
  page,
}) => {
  const api = await linkApi(page);
  await page.goto('/catalog');
  const raw = `https://www.ozon.ru/product/plate-1599981568/?utm_source=${'a'.repeat(350)}`;
  await paste(page, raw);
  await expect(page.getByPlaceholder('Поиск', { exact: true })).toHaveValue(raw);
  await expect(page.getByText('Подбираем похожие товары…')).toBeVisible();
  await expect(page.getByText('Платье из Ozon', { exact: true })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`source_search=${uuid(777)}`));
  expect(page.url()).not.toContain('ozon.ru');
  expect(api.calls.some((call) => call.includes('/search?q=https'))).toBe(false);
  await page.getByText(FOUND[0]?.title ?? '', { exact: true }).click();
  await expect(page).toHaveURL(/\/catalog\/p\//);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page.getByText('Платье из Ozon', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText('Платье из Ozon', { exact: true })).toBeVisible();
  expect(api.posts()).toBe(1);
});
test('ошибка и повтор отличаются от пустой выдачи', async ({ page }) => {
  const api = await linkApi(page, { failed: true });
  await page.goto('/home');
  await paste(page, 'https://www.wildberries.ru/catalog/28696396/detail.aspx');
  await expect(page.getByText(/Не удалось получить товар с маркетплейса/)).toBeVisible();
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect.poll(api.posts).toBe(2);
  await page.getByPlaceholder('Поиск', { exact: true }).fill('Штаны');
  await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeVisible();
});
test('вставка артикула WB запускает подбор; reload не создаёт повторный POST', async ({ page }) => {
  const api = await linkApi(page, { wildberries: true });
  await page.goto('/home');
  await paste(page, '103366108');
  await expect(page.getByText('Джемпер из Wildberries', { exact: true })).toBeVisible();
  await expect(page.getByPlaceholder('Поиск', { exact: true })).toHaveValue('103366108');
  await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeVisible();
  expect(api.inputs).toEqual(['103366108']);
  expect(api.calls.some((call) => call.includes('/search?'))).toBe(false);
  await expect(page).toHaveURL(new RegExp(`source_search=${uuid(777)}`));
  expect(page.url()).not.toContain('103366108');
  await page.reload();
  await expect(page.getByText('Джемпер из Wildberries', { exact: true })).toBeVisible();
  expect(api.posts()).toBe(1);
});
test('готовый пустой подбор и возврат на таб', async ({ page }) => {
  const api = await linkApi(page, { empty: true });
  const empty = page
    .locator('[data-tab-pane="catalog"]')
    .getByText('Похожих товаров пока не нашли', { exact: true });
  await page.goto(`/catalog/c/${WOMEN}`);
  await paste(page, 'https://market.yandex.ru/card/pizhama-mozuleva/4715107147');
  const sourceUrl = new URL(`/catalog/c/${WOMEN}?source_search=${uuid(777)}`, page.url()).href;
  await expect(page).toHaveURL(sourceUrl);
  await expect(empty).toBeVisible();
  await page.getByRole('button', { name: 'Избранное', exact: true }).click();
  // URL меняется раньше разрешения маршрута: до появления экрана «Каталог» ещё активен,
  // и нажатие на него ведёт к корню таба, а не возвращает сохранённый поиск (PLAN §5.1).
  await expect(
    page
      .locator('[data-tab-pane="favorites"]')
      .getByRole('searchbox', { name: 'Найти в избранном' }),
  ).toBeVisible();
  await expect(empty).toBeHidden();
  await page.getByRole('button', { name: 'Каталог', exact: true }).click();
  await expect(page).toHaveURL(sourceUrl);
  await expect(empty).toBeVisible();
  expect(api.posts()).toBe(1);
});
for (const raw of ['https://www.ozon.ru/product/plate-1599981568/', '103366108']) {
  test(`ручной ${raw} ждёт Enter; смена/очистка не принимает старый результат`, async ({
    page,
  }) => {
    const api = await linkApi(page, { delay: 900, wildberries: raw === '103366108' });
    await page.goto('/catalog');
    const input = page.getByPlaceholder('Поиск', { exact: true });
    await input.fill(raw);
    // Пройти окно обычного debounce: артикул/URL не запускает ни текстовый поиск, ни POST.
    await page.waitForTimeout(450);
    expect(api.posts()).toBe(0);
    expect(api.calls.some((call) => call.includes('/search?'))).toBe(false);
    await input.press('Enter');
    await expect.poll(api.posts).toBe(1);
    expect(api.inputs).toEqual([raw]);
    await input.fill('Штаны');
    await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeVisible();
    await page.waitForTimeout(1300);
    await expect(page.getByText('Платье из Ozon')).toHaveCount(0);
    await expect(page.getByText('Джемпер из Wildberries')).toHaveCount(0);
    await input.fill('');
    await expect(page).toHaveURL(/\/catalog$/);
    await expect(page.getByRole('button', { name: 'Женщинам', exact: true })).toBeVisible();
  });
}
