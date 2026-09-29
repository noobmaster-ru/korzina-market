import { expect, test } from '@playwright/test';
import { mockApi } from './mock-api.ts';

// RUM (§5.3): web-vitals в браузере → POST /api/v1/rum по клиенту Telegram (мок dev — tdesktop).
// LCP окончателен после первого касания: тогда уходит первый отчёт — с TTFB и FCP.

test('после первого касания — отчёт с TTFB, FCP и LCP', async ({ page }) => {
  await mockApi(page);
  const reports: unknown[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/v1/rum') reports.push(request.postDataJSON());
  });
  await page.goto('/home');
  await expect(page.getByText('ВАЖНО!')).toBeVisible();
  await page.getByText('ВАЖНО!').click();

  await expect.poll(() => reports.length).toBe(1);
  const [report] = reports as Array<{ platform: string; metrics: Array<{ name: string }> }>;
  expect(report?.platform).toBe('tdesktop');
  expect(report?.metrics.map((metric) => metric.name).sort()).toEqual(['FCP', 'LCP', 'TTFB']);
});
