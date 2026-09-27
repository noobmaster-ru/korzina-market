// Playwright для визуальной сверки историй Storybook с эталонами (PLAN §18 п.3, этап 2.3):
// `pnpm --filter @tema/ui test:visual`. Стенд — STORYBOOK_URL или свой `storybook dev`
// на отдельном порту (уже запущенный на нём переиспользуется). Браузер — установленный
// Google Chrome, браузеры Playwright не скачиваем.
import { defineConfig } from '@playwright/test';
import { CHROME_ARGS, CONTEXT_OPTIONS } from './visual/harness/capture.ts';
import {
  playwrightStorybook,
  STORYBOOK_ENV,
  storybookDevCommand,
} from './visual/harness/storybook.ts';
import { PACKAGE_DIR } from './visual/lib/paths.ts';

const storybook = playwrightStorybook();

export default defineConfig({
  testDir: './visual/specs',
  // Только папка Playwright: её чистят перед каждым прогоном, а соседние результаты
  // visual:compare (visual/.output/<storyId>) трогать нельзя.
  outputDir: './visual/.output/playwright',
  timeout: 120_000,
  fullyParallel: true,
  // Каждый воркер — отдельный Chrome @3x; на машине с 8 ГБ больше 4 не нужно.
  workers: process.env.CI ? 2 : 4,
  forbidOnly: Boolean(process.env.CI),
  reporter: [
    ['list'],
    ['html', { outputFolder: './visual/.output/playwright-report', open: 'never' }],
  ],
  use: {
    ...CONTEXT_OPTIONS,
    channel: 'chrome',
    launchOptions: { args: CHROME_ARGS },
    baseURL: storybook.url,
    trace: 'off',
  },
  webServer: storybook.external
    ? undefined
    : {
        command: storybookDevCommand(storybook.port),
        cwd: PACKAGE_DIR,
        url: `${storybook.url}/index.json`,
        reuseExistingServer: true,
        timeout: 180_000,
        stdout: 'ignore',
        stderr: 'pipe',
        env: STORYBOOK_ENV,
      },
});
