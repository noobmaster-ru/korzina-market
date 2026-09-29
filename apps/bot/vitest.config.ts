import { testEnvFromFile } from '@tema/db/env';
import { defineConfig } from 'vitest/config';

// Тесты сценариев бота идут на живом Postgres и Valkey (infra/compose.yaml): одноразовая БД на
// набор, ключи Valkey с префиксом прогона. Серверы — TEST_DATABASE_URL и TEST_VALKEY_URL из
// окружения или корневого .env.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    env: testEnvFromFile(new URL('../../.env', import.meta.url)),
  },
});
