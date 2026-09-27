/// <reference types="vitest/config" />
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const appDir = import.meta.dirname;
const repoRoot = resolve(appDir, '../..');

function list(value: string | undefined): string[] | undefined {
  const items = value
    ?.split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  return items?.length ? items : undefined;
}

export default defineConfig(({ mode, command }) => {
  // Настройки dev-сервера — в корневом .env (как у остальных приложений) или в .env.local рядом.
  // Только для `vite` (serve): loadEnv, встретив NODE_ENV в файле (в корневом .env для dev —
  // development), подменяет режим сборки через VITE_USER_NODE_ENV, и `vite build` собрал бы
  // dev-React и dev-antd.
  const env =
    command === 'serve'
      ? { ...loadEnv(mode, repoRoot, 'ADMIN_'), ...loadEnv(mode, appDir, 'ADMIN_') }
      : {};

  return {
    plugins: [react()],
    server: {
      // Dev-Caddy (infra/caddy/Caddyfile.dev) проксирует https://admin.localhost:8443 на :5174,
      // а /api/admin/* — в API на :3000: один origin, как в проде (cookie сессии, §11).
      // 127.0.0.1, а не localhost: на macOS localhost может разрешиться только в ::1,
      // а host.docker.internal ведёт на IPv4. На Linux — ADMIN_DEV_HOST=<IP docker-моста>.
      host: env.ADMIN_DEV_HOST || '127.0.0.1',
      port: 5174,
      strictPort: true,
      allowedHosts: list(env.ADMIN_DEV_ALLOWED_HOSTS),
    },
    preview: {
      host: '127.0.0.1',
      port: 4174,
      strictPort: true,
    },
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      // antd + Refine — большой, но единственный общий чанк; экраны грузятся лениво (App.tsx).
      // Админка — внутренний инструмент без бюджета §5.3, предупреждение Vite о размере не нужно.
      chunkSizeWarningLimit: 2048,
    },
    test: {
      environment: 'happy-dom',
      include: ['test/**/*.test.{ts,tsx}'],
      restoreMocks: true,
      unstubGlobals: true,
    },
  };
});
