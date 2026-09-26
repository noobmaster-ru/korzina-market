/// <reference types="vitest/config" />
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { cspHashes } from './tooling/csp-hashes.ts';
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

export default defineConfig(({ mode }) => {
  // Настройки dev-сервера — в корневом .env (как у остальных приложений) или в .env.local
  // рядом; VITE_DEV_INIT_DATA Vite сам берёт из apps/miniapp/.env.local.
  const env = { ...loadEnv(mode, repoRoot, 'MINIAPP_'), ...loadEnv(mode, appDir, 'MINIAPP_') };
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
    },
    test: {
      environment: 'happy-dom',
      include: ['test/**/*.test.{ts,tsx}', 'tooling/**/*.test.ts'],
      restoreMocks: true,
      unstubGlobals: true,
    },
  };
});
