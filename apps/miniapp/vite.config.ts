/// <reference types="vitest/config" />
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { cspHashes } from './tooling/csp-hashes.ts';
import { deferredStyles } from './tooling/deferred-styles.ts';
import { forbidInBundle } from './tooling/forbid-in-bundle.ts';

const appDir = import.meta.dirname;
const repoRoot = resolve(appDir, '../..');

function list(value: string | undefined): string[] | undefined {
  const items = value
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items?.length ? items : undefined;
}

function port(value: string | undefined): number | undefined {
  return value ? Number.parseInt(value, 10) : undefined;
}

export default defineConfig(({ mode, command }) => {
  // Настройки dev-сервера — в корневом .env (как у остальных приложений) или в .env.local
  // рядом; VITE_DEV_INIT_DATA Vite сам берёт из apps/miniapp/.env.local.
  // Только для `vite` (serve): loadEnv, встретив NODE_ENV в файле (в корневом .env для dev —
  // development), подменяет режим сборки через VITE_USER_NODE_ENV, и `vite build` собрал бы
  // dev-бандл с моком Telegram (его ловит forbidInBundle).
  const env =
    command === 'serve'
      ? { ...loadEnv(mode, repoRoot, 'MINIAPP_'), ...loadEnv(mode, appDir, 'MINIAPP_') }
      : {};
  const wsClientPort = port(env.MINIAPP_DEV_WS_CLIENT_PORT);

  return {
    plugins: [
      // Плагин роутера — строго до react() (документация TanStack Router).
      tanstackRouter({
        target: 'react',
        autoCodeSplitting: true,
        addExtensions: true,
        quoteStyle: 'single',
        // Временные файлы генератора — не в .tanstack/ рядом с кодом (его нет в .gitignore).
        tmpDir: 'node_modules/.tmp/tanstack-router',
      }),
      react(),
      tailwindcss(),
      deferredStyles(),
      cspHashes(),
      forbidInBundle(),
    ],
    server: {
      // Dev-Caddy (infra/caddy/Caddyfile.dev) проксирует https://app.localhost:8443 на :5173.
      // 127.0.0.1, а не localhost: на macOS localhost может разрешиться только в ::1,
      // а host.docker.internal ведёт на IPv4. На Linux — MINIAPP_DEV_HOST=0.0.0.0.
      host: env.MINIAPP_DEV_HOST || '127.0.0.1',
      port: 5173,
      strictPort: true,
      // localhost, *.localhost и IP Vite разрешает сам; туннели для проверки в настоящем
      // Telegram — через MINIAPP_DEV_ALLOWED_HOSTS.
      allowedHosts: list(env.MINIAPP_DEV_ALLOWED_HOSTS),
      // HMR по умолчанию идёт на хост и порт страницы по wss — то есть через Caddy.
      // clientPort нужен, только если прокси публикует другой порт.
      ...(wsClientPort ? { ws: { clientPort: wsClientPort } } : {}),
    },
    preview: {
      host: '127.0.0.1',
      port: 4173,
      strictPort: true,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      // Граф чанков для бюджетов §5.3 (.size-limit.ts). В образ не попадает (infra/docker/Dockerfile).
      manifest: true,
      rolldownOptions: {
        output: {
          // Всё, что старт импортирует статически, — одним чанком (§5.3, этап 3.9). Без группы
          // Rolldown выносит модули, общие у главной с ленивыми маршрутами, в мелкие общие чанки:
          // 14 файлов на старте и +6 КБ gz, по отдельности они сжимаются хуже. Мелкие общие
          // чанки маршрутов не сливаем: маршрут потянул бы чужой код (профиль +3,8 КБ, шторки +3,4).
          codeSplitting: { groups: [{ name: 'app', tags: ['$initial'] }] },
        },
      },
    },
    test: {
      environment: 'happy-dom',
      include: ['test/**/*.test.{ts,tsx}', 'tooling/**/*.test.ts'],
      restoreMocks: true,
      unstubGlobals: true,
    },
  };
});
