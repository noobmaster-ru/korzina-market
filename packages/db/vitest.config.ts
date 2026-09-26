import { defineConfig } from 'vitest/config';
import { testEnvFromFile } from './src/env.ts';

// Интеграционные тесты на живом Postgres (infra/compose.yaml): у каждого набора своя
// одноразовая БД (src/testing.ts). Сервер — TEST_DATABASE_URL из окружения или корневого .env.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: testEnvFromFile(new URL('../../.env', import.meta.url)),
  },
});
