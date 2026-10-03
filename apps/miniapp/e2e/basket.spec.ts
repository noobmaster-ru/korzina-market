import { expect, type Page, test } from '@playwright/test';
import type { BasketSearchResult } from '@tema/contracts';
import { formatPrice } from '../src/format.ts';
import { FOUND, mockApi, SUPPLIER, uuid, WOMEN } from './mock-api.ts';

const inputUrl = 'https://www.wildberries.ru/basket?shareId=shared-fixture';

test('очистка общей ссылки и результата корзины возвращает инструкцию; курсор чёрный', async ({
  page,
}) => {
  await basketApi(page);
  await page.goto('/catalog/wb-basket');
  const input = page.getByPlaceholder('Ссылка на корзину WB');
  await input.fill(inputUrl);
  await expect(input).toHaveCSS('caret-color', 'rgb(0, 0, 0)');
  await input.press('Enter');
  await expect(page).toHaveURL(/basket_search=/);
  await page.getByRole('button', { name: 'Очистить поиск' }).click();
  await expect(page).toHaveURL(/\/catalog\/wb-basket$/);
  await expect(input).toHaveValue('');
  await expect(input).toBeFocused();
  await expect(page.getByText('Как пользоваться', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Очистить поиск' })).toHaveCount(0);
});
const source = (id: string) => ({
  marketplace: 'wildberries' as const,
  product_id: id,
  canonical_url: `https://www.wildberries.ru/catalog/${id}/detail.aspx`,
  title: `Исходный товар ${id}`,
});
const ready = (): BasketSearchResult => ({
  status: 'ready',
  search_id: uuid(778),
  catalog_version: 1,
  ranking_version: '2',
  items: [
    {
      line_id: '0',
      product_id: '1',
      variant_id: '10',
      quantity: 2,
      source: source('1'),
      candidates: FOUND.slice(0, 2),
      selected: FOUND[0]?.id ?? null,
    },
    {
      line_id: '1',
      product_id: '1',
      variant_id: '11',
      quantity: 1,
      source: source('1'),
      candidates: FOUND.slice(0, 2),
      selected: FOUND[1]?.id ?? null,
    },
    {
      line_id: '2',
      product_id: '2',
      variant_id: '20',
      quantity: 3,
      candidates: [],
      selected: null,
      code: 'title_not_found',
    },
  ],
});
async function basketApi(
  page: Page,
  { failed = '', empty = false, delay = 0, large = false } = {},
) {
  const calls = await mockApi(page, { access: 'inactive' });
  const inputs: string[] = [];
  let polls = 0;
  await page.route('**/api/v1/search/by-basket**', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      inputs.push(req.postDataJSON().url);
      await route.fulfill({
        status: 202,
        json: {
          status: 'pending',
          search_id: uuid(778),
          phase: 'fetching',
          completed: 0,
          total: null,
          retry_after_ms: 2000,
        },
      });
      return;
    }
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    polls++;
    if (failed) {
      await route.fulfill({
        status: failed === 'expired' ? 410 : 200,
        json: { status: 'failed', code: failed },
      });
      return;
    }
    if (polls === 1) {
      await route.fulfill({
        json: {
          status: 'pending',
          search_id: uuid(778),
          phase: 'matching',
          completed: 1,
          total: 3,
          retry_after_ms: 2000,
        },
      });
      return;
    }
    const body = ready();
    if (empty && body.status === 'ready') body.items = [];
    if (large && body.status === 'ready')
      body.items = Array.from({ length: 50 }, (_, i) => ({
        line_id: String(i),
        product_id: String(100 + i),
        variant_id: String(1000 + i),
        quantity: 999,
        source: source(String(100 + i)),
        candidates: FOUND.slice(0, 2),
        selected: i < 2 ? (FOUND[i]?.id ?? null) : null,
      }));
    await route.fulfill({ json: body });
  });
  return { calls, inputs };
}
async function paste(page: Page, raw = inputUrl, placeholder = 'Поиск') {
  await page.getByPlaceholder(placeholder, { exact: true }).evaluate((input, text) => {
    const clipboard = new DataTransfer();
    clipboard.setData('text/plain', text);
    input.dispatchEvent(
      new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: clipboard }),
    );
  }, raw);
}
test('меню WB → инструкция корзины → подбор; общая ссылка не уходит в URL и текстовый поиск', async ({
  page,
}, testInfo) => {
  const api = await basketApi(page);
  await page.goto('/catalog');
  await page.getByRole('button', { name: 'Поиск по ссылке на корзину WB', exact: true }).click();
  await expect(page).toHaveURL(/\/catalog\/wb-basket$/);
  await expect(page.getByRole('heading', { name: 'Как пользоваться', exact: true })).toBeVisible();
  await expect(page.getByText(/не больше 50 позиций/)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath('wb-basket-guide.png') });
  await paste(page, inputUrl, 'Ссылка на корзину WB');
  await expect(page.getByText('Подобрано 2 из 3 позиций')).toBeVisible();
  expect(api.inputs).toEqual([inputUrl]);
  expect(
    api.calls.some((call) => call.includes('/search?') || call.includes('/search/by-link')),
  ).toBe(false);
  expect(page.url()).not.toContain('shareId');
  expect(page.url()).not.toContain('shared-fixture');
  await page.reload();
  await expect(page.getByText('Подобрано 2 из 3 позиций')).toBeVisible();
  expect(api.inputs).toHaveLength(1);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByRole('heading', { name: 'Поиск WB', exact: true })).toBeVisible();
});
test('общая корзина: прогресс, частичный результат, количества/варианты, сумма и ручной выбор', async ({
  page,
}, testInfo) => {
  const api = await basketApi(page);
  await page.goto('/home');
  await paste(page);
  await expect(page.getByText('Обработано 1 из 3 позиций')).toBeVisible();
  await expect(page.getByText('Подобрано 2 из 3 позиций')).toBeVisible();
  await expect(page.getByText('Размер и цвет уточните у поставщика.')).toBeVisible();
  await expect(page.getByText('Артикул WB: 1 · 2 шт.')).toBeVisible();
  await expect(page.getByText('Артикул WB: 1 · 1 шт.')).toBeVisible();
  await expect(page.getByText('Карточка этого товара Wildberries недоступна.')).toBeVisible();
  const sum = (FOUND[0]?.price ?? 0) * 2 + (FOUND[1]?.price ?? 0);
  await expect(
    page.getByText(`Стоимость выбранных товаров: ${formatPrice(sum, 'RUB', null)}`),
  ).toBeVisible();
  expect(api.inputs).toEqual([inputUrl]);
  await page.screenshot({ path: testInfo.outputPath('basket.png') });
  await expect(page).toHaveURL(new RegExp(`basket_search=${uuid(778)}`));
  for (const secret of ['shareId', 'shared-fixture', 'wildberries.ru'])
    expect(page.url()).not.toContain(secret);
  expect(
    api.calls.some((call) => call.includes('/search?') || call.includes('/search/by-link')),
  ).toBe(false);
  const first = page.getByRole('region', { name: 'Исходный товар 1', exact: true }).first();
  await first.locator('summary').click();
  await first.getByRole('button', { name: 'Выбрать этот товар', exact: true }).click();
  const newSum = (FOUND[1]?.price ?? 0) * 3;
  await expect(
    page.getByText(`Стоимость выбранных товаров: ${formatPrice(newSum, 'RUB', null)}`),
  ).toBeVisible();
  await first.locator('summary').click();
  await first
    .getByText(FOUND[1]?.title ?? '', { exact: true })
    .first()
    .click();
  await expect(page).toHaveURL(/\/home\/p\//);
  await page.getByRole('button', { name: 'Назад', exact: true }).click();
  await expect(
    page.getByText(`Стоимость выбранных товаров: ${formatPrice(newSum, 'RUB', null)}`),
  ).toBeVisible();
  await page.reload();
  await expect(page.getByText('Подобрано 2 из 3 позиций')).toBeVisible();
  expect(api.inputs).toHaveLength(1);
  await expect(page.getByPlaceholder('Поиск', { exact: true })).toHaveValue('');
  const browserStorage = await page.evaluate(() =>
    JSON.stringify({ local: { ...localStorage }, session: { ...sessionStorage } }),
  );
  expect(browserStorage).not.toContain('shared-fixture');
  expect(browserStorage).not.toContain('Исходный товар');
});
test('пустая корзина и ошибка не смешиваются; повтор и возврат к текстовому поиску', async ({
  page,
}) => {
  const api = await basketApi(page, { failed: 'basket_not_found' });
  await page.goto('/home');
  await paste(page);
  await expect(
    page.getByText('Корзина недоступна. Проверьте общую ссылку в Wildberries.'),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Повторить', exact: true }).click();
  await expect.poll(() => api.inputs.length).toBe(2);
  await page.getByPlaceholder('Поиск', { exact: true }).fill('Штаны');
  await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeVisible();
  await page.getByPlaceholder('Поиск', { exact: true }).fill('');
  await expect(page).toHaveURL(/\/home$/);
});
test('пустая корзина в категории остаётся пустой после reload', async ({ page }) => {
  const api = await basketApi(page, { empty: true });
  await page.goto(`/catalog/c/${WOMEN}`);
  await paste(page);
  await expect(page.getByText('В общей корзине пока нет товаров.')).toBeVisible();
  await page.reload();
  await expect(page.getByText('В общей корзине пока нет товаров.')).toBeVisible();
  expect(api.inputs).toHaveLength(1);
});
test('цены и сумма корзины в KZT; контакты выбранного товара остаются за paywall', async ({
  page,
}) => {
  const api = await basketApi(page);
  await page.goto('/catalog');
  await paste(page);
  await expect(page.getByText('Подобрано 2 из 3 позиций')).toBeVisible();
  await page.getByRole('button', { name: 'Профиль', exact: true }).click();
  const currency = page
    .locator('[data-tab-pane="profile"]')
    .getByRole('radiogroup', { name: 'Валюта товаров' });
  await currency.getByRole('radio', { name: /KZT/ }).click();
  await expect(currency.getByRole('radio', { name: /KZT/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await page.getByRole('button', { name: 'Каталог', exact: true }).click();
  const sum = (FOUND[0]?.price ?? 0) * 2 + (FOUND[1]?.price ?? 0);
  await expect(
    page.getByText(
      `Стоимость выбранных товаров: ${formatPrice(sum, 'KZT', { kzt_per_rub: 5.94, date: '2026-09-28' })}`,
    ),
  ).toBeVisible();
  const first = page.getByRole('region', { name: 'Исходный товар 1', exact: true }).first();
  await first
    .getByText(FOUND[0]?.title ?? '', { exact: true })
    .first()
    .click();
  await page.getByRole('button', { name: 'Контакты поставщика' }).click();
  await expect(page).toHaveURL(/\?sheet=payment$/);
  expect(api.calls).not.toContain(`POST /api/v1/suppliers/${SUPPLIER.id}/contacts`);
});
test('ручная ссылка ждёт Enter; очистка не принимает поздний результат', async ({ page }) => {
  const api = await basketApi(page, { delay: 900 });
  await page.goto('/catalog');
  const input = page.getByPlaceholder('Поиск', { exact: true });
  await input.fill(inputUrl);
  await page.waitForTimeout(450);
  expect(api.inputs).toEqual([]);
  await input.press('Enter');
  await expect.poll(() => api.inputs.length).toBe(1);
  await input.fill('Штаны');
  await expect(page.getByText(FOUND[0]?.title ?? '', { exact: true })).toBeVisible();
  await page.waitForTimeout(1300);
  await expect(page.getByText('Похожая корзина')).toHaveCount(0);
  await input.fill('');
  await expect(page).toHaveURL(/\/catalog$/);
});
test('истёкшая сессия после reload не делает POST без исходной ссылки', async ({ page }) => {
  const api = await basketApi(page, { failed: 'expired' });
  await page.goto(`/home?basket_search=${uuid(778)}`);
  await expect(
    page.getByText('Подбор корзины устарел. Вставьте общую ссылку ещё раз.'),
  ).toBeVisible();
  await expect(
    page.getByText('Чтобы повторить подбор, вставьте ссылку на корзину ещё раз.'),
  ).toBeVisible();
  expect(api.inputs).toEqual([]);
});
test('предельные 50 строк не обрезаются; последняя позиция и варианты доступны при прокрутке', async ({
  page,
}) => {
  await basketApi(page, { large: true });
  await page.goto('/catalog');
  await paste(page);
  await expect(page.getByText('Подобрано 2 из 50 позиций')).toBeVisible();
  const sections = page.getByRole('region', { name: /^Исходный товар/ });
  await expect(sections).toHaveCount(50);
  const last = page.getByRole('region', { name: 'Исходный товар 149', exact: true });
  await last.scrollIntoViewIfNeeded();
  await expect(last.getByText('Артикул WB: 149 · 999 шт.')).toBeVisible();
  await last.locator('summary').click();
  await last.getByRole('button', { name: 'Выбрать этот товар', exact: true }).first().click();
  await expect(page.getByText('Подобрано 3 из 50 позиций')).toBeAttached();
});
