import { testEnvFromFile } from '@tema/db/env';
import { defineConfig } from 'vitest/config';

// Интеграционные тесты на живых Postgres и Valkey (infra/compose.yaml): у каждого файла своя
// одноразовая БД (@tema/db/testing) и свой префикс ключей Valkey, поэтому файлы идут параллельно.
// Серверы — TEST_DATABASE_URL и TEST_VALKEY_URL из окружения или корневого .env.
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: testEnvFromFile(new URL('../../.env', import.meta.url)),
  },
});
