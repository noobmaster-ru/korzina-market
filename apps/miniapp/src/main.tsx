import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { bootstrapQueryKey, bootstrapQueryOptions } from './api/bootstrap.ts';
import { createApiClient } from './api/client.ts';
import { createQueryClient } from './api/query-client.ts';
import {
  getRawInitData,
  launchPlatform,
  markDevicePerformance,
  mountPlatform,
} from './platform/index.ts';
import { createAppRouter } from './router.ts';
import { startRum } from './rum.ts';
import { loadAppStyles, takeEarlyBootstrap } from './shell/boot.ts';
import './styles.css';

async function start(): Promise<void> {
  if (import.meta.env.DEV) {
    // Мок Telegram для обычного браузера. В прод-сборке ветка вырезается целиком, а
    // tooling/forbid-in-bundle.ts роняет сборку, если мок всё же попал в бандл.
    const { installDevTelegramEnv } = await import('./platform/dev-env.ts');
    installDevTelegramEnv();
  }

  // Слабый Android — без свечений и размытия шторки (§5.3): до первого рендера.
  markDevicePerformance();

  const queryClient = createQueryClient();
  const api = createApiClient({
    getInitData: getRawInitData,
    onBootstrap: (data) => queryClient.setQueryData(bootstrapQueryKey, data),
    earlyBootstrap: takeEarlyBootstrap(),
  });

  // Шаг 1 §5.2 — синхронно и до роутера: init() кэширует launch params из фрагмента URL.
  const platform = launchPlatform();
  // bootstrap стартует сразу, параллельно монтированию SDK и первому рендеру (§5.3); обычно его
  // запрос уже отправил инлайн-скрипт index.html. После него — RUM: отчётам нужна сессия.
  if (platform.rawInitData !== undefined) {
    void queryClient.prefetchQuery(bootstrapQueryOptions(api)).then(() => {
      if (queryClient.getQueryState(bootstrapQueryKey)?.status === 'success') {
        void startRum({ api, client: platform.client });
      }
    });
  }

  const router = createAppRouter({ queryClient, api, platform });
  const container = document.getElementById('root');
  if (!container) {
    throw new Error('index.html: нет #root');
  }
  // Пока грузился JS, на экране был скелетон из index.html со своим CSS; стили приложения —
  // до первого рендера (§5.3).
  await loadAppStyles();
  createRoot(container).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </StrictMode>,
  );

  // Шаги 2–7 §5.2 — по порядку, но рендер их не ждёт: если клиент не ответит на запросы
  // viewport и safe area, экран не простоит пустым до таймаута (§5.3). Промис не отклоняется.
  void mountPlatform();
}

void start();
