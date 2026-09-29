import { expect, test } from '@playwright/test';
import { mockApi } from './mock-api.ts';

// Слабые Android (§5.3, этап 3.9): Telegram пишет класс устройства в конец user agent. На LOW —
// без свечений и размытия подложки шторки, inset-ободки остаются.

const userAgent = (performanceClass: string) =>
  'Mozilla/5.0 (Linux; Android 14; SM-A546B; wv) AppleWebKit/537.36 (KHTML, like Gecko) ' +
  `Chrome/129.0 Mobile Safari/537.36 Telegram-Android/11.2.3 (Samsung SM-A546B; Android 14; SDK 34; ${performanceClass})`;

/** Свечение активного таба нав-бара — `glow-nav` (§12.2). */
const GLOW_NAV = 'rgba(10, 128, 251, 0.3) 0px 11px 22px 0px';

async function openSortSheet(page: import('@playwright/test').Page) {
  await page.goto('/catalog/promo?sheet=sort');
  await expect(page.getByRole('dialog')).toBeVisible();
  return page.locator('.backdrop-blur-backdrop');
}

test.describe('класс LOW', () => {
  test.use({ userAgent: userAgent('LOW') });

  test('без свечений и размытия шторки', async ({ page }) => {
    await mockApi(page);
    await page.goto('/home');
    await expect(page.locator('html')).toHaveAttribute('data-perf', 'low');
    const active = page.locator('nav button[aria-current="page"]');
    const shadow = await active.evaluate((el) => getComputedStyle(el).boxShadow);
    expect(shadow).not.toContain(GLOW_NAV);
    // Ободки рецепта на месте: снято только свечение.
    expect(shadow).toContain('inset');

    const backdrop = await openSortSheet(page);
    expect(await backdrop.evaluate((el) => getComputedStyle(el).backdropFilter)).toBe('none');
  });
});

test.describe('класс AVERAGE', () => {
  test.use({ userAgent: userAgent('AVERAGE') });

  test('свечения и размытие на месте', async ({ page }) => {
    await mockApi(page);
    await page.goto('/home');
    await expect(page.locator('html')).not.toHaveAttribute('data-perf', 'low');
    const active = page.locator('nav button[aria-current="page"]');
    expect(await active.evaluate((el) => getComputedStyle(el).boxShadow)).toContain(GLOW_NAV);

    const backdrop = await openSortSheet(page);
    expect(await backdrop.evaluate((el) => getComputedStyle(el).backdropFilter)).toBe('blur(8px)');
  });
});
