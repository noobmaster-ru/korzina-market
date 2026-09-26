import { testEnvFromFile } from '@tema/db/env';
import { defineConfig } from 'vitest/config';

// Интеграционные тесты pg-boss на живом Postgres (infra/compose.yaml), каждый в своей схеме.
// Сервер — TEST_DATABASE_URL из окружения или корневого .env.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: testEnvFromFile(new URL('../../.env', import.meta.url)),
  },
});
