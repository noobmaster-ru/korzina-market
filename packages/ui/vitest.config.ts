import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Компоненты — в DOM (happy-dom); визуальная сверка (visual/lib, visual/harness) — в Node
    // (в её тестах `// @vitest-environment node`). Спеки Playwright (visual/specs) — не здесь.
    environment: 'happy-dom',
    include: [
      'test/**/*.test.{ts,tsx}',
      'src/**/*.test.{ts,tsx}',
      'visual/lib/**/*.test.ts',
      'visual/harness/**/*.test.ts',
    ],
    restoreMocks: true,
  },
});
