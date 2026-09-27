// Стенд компонентов дизайн-системы (PLAN §12.7, этап 2.3): Storybook 10 на Vite.
// Истории — рядом с компонентами (src/**/*.stories.tsx). Те же истории снимает харнесс
// визуальной сверки (visual/harness), поэтому стенд обязан подниматься без интерактива.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { StorybookConfig } from '@storybook/react-vite';
import type { Plugin } from 'vite';

// Фикстуры (фото товаров, аватары, вырезанные из скриншотов) генерирует
// `pnpm --filter @tema/ui fixtures`; папка в .gitignore, поэтому подключаем её, только если есть.
const fixturesDir = fileURLToPath(new URL('../visual/fixtures', import.meta.url));
const stylesPath = fileURLToPath(new URL('../src/styles.css', import.meta.url));

/**
 * Tailwind в dev пересобирает CSS, когда меняется файл из графа модулей, а новый файл
 * (свежая история или компонент) в граф ещё не попал — его классы появились бы только после
 * повторного сохранения или перезапуска. При добавлении исходника перезагружаем styles.css.
 */
function tailwindNewFiles(): Plugin {
  return {
    name: 'tema:tailwind-new-files',
    apply: 'serve',
    configureServer(server) {
      server.watcher.on('add', (file) => {
        if (!/\.[cm]?[jt]sx?$/.test(file)) return;
        for (const mod of server.moduleGraph.getModulesByFile(stylesPath) ?? []) {
          void server.reloadModule(mod);
        }
      });
    },
  };
}

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  framework: { name: '@storybook/react-vite', options: {} },
  core: {
    disableTelemetry: true,
    disableWhatsNewNotifications: true,
  },
  staticDirs: existsSync(fixturesDir) ? [{ from: fixturesDir, to: '/fixtures' }] : [],
  async viteFinal(viteConfig) {
    // vite.config у пакета нет: компоненты собирает приложение. React-плагин (JSX, Fast Refresh)
    // и Tailwind 4 (токены из @tema/ui-tokens/theme.css) подключаем здесь.
    const [{ mergeConfig }, { default: react }, { default: tailwindcss }] = await Promise.all([
      import('vite'),
      import('@vitejs/plugin-react'),
      import('@tailwindcss/vite'),
    ]);
    return mergeConfig(viteConfig, {
      plugins: [react(), tailwindcss(), tailwindNewFiles()],
      // Стенд не уходит пользователям: бюджеты бандла — у Mini App (§5.3), не здесь.
      build: { chunkSizeWarningLimit: 4096 },
    });
  },
};

export default config;
