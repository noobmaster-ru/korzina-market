import { defineConfig, type Plugin } from 'vite';

// Прод-сборка (PLAN §3, §13.3): ESM-бандлы для Node 24 с двумя входами —
// dist/main.js (сервер) и dist/migrate.js (миграции перед деплоем). Общий код входов — в dist/chunks/.
//
// @tema/* — JIT-пакеты с исходниками на TS, поэтому входят в бандл. Сторонний пакет остаётся
// external (и ставится в образ из lockfile через pnpm deploy) только если он объявлен в
// package.json самого приложения: при build Vite резолвит bare-импорты от root приложения,
// а не от импортёра. Зависимость @tema/*, не объявленная здесь, молча попала бы в бандл
// второй копией (так было с kysely и pg из @tema/db) — это ловит forbidBundledDependencies().
export default defineConfig({
  plugins: [forbidBundledDependencies()],
  build: {
    ssr: true,
    target: 'node24',
    outDir: 'dist',
    emptyOutDir: true,
    // Образ запускается с --enable-source-maps: стеки в логах и GlitchTip указывают на исходники.
    sourcemap: true,
    rolldownOptions: {
      input: {
        main: 'src/main.ts',
        migrate: 'src/migrate.ts',
        'service-check': 'src/service-check.ts',
        // Создание администратора в прод-образе (§11): node dist/admin-create.js --email … --role …
        'admin-create': 'scripts/admin-create.ts',
        // Сиды каталога (1.7), разово на окружение: node dist/seed.js
        seed: 'src/seed.ts',
        // Импорт каталога из книги Excel (Садовод): node dist/catalog-import.js sadovod <каталог>
        'catalog-import': 'src/catalog-import.ts',
        'catalog-avatars': 'src/catalog-avatars.ts',
      },
      output: {
        entryFileNames: '[name].js',
        chunkFileNames: 'chunks/[name]-[hash].js',
      },
    },
  },
  ssr: {
    noExternal: [/^@tema\//],
  },
});

// Роняет сборку, если в бандл попал код из node_modules: значит, сторонний пакет не объявлен
// в package.json приложения (см. выше). Модули, целиком вырезанные tree-shaking, не считаются.
function forbidBundledDependencies(): Plugin {
  return {
    name: 'tema:forbid-bundled-dependencies',
    apply: 'build',
    generateBundle(_options, bundle) {
      const packages = new Set<string>();
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk') continue;
        for (const [id, info] of Object.entries(output.modules)) {
          // …/node_modules/<pkg>/… или …/node_modules/@scope/<pkg>/… (последнее вхождение — для .pnpm).
          const name = /.*[\\/]node_modules[\\/]((?:@[^\\/]+[\\/])?[^\\/]+)/.exec(id)?.[1];
          if (name !== undefined && info.renderedLength > 0) packages.add(name.replace('\\', '/'));
        }
      }
      if (packages.size > 0) {
        this.error(
          `В бандл попал код сторонних пакетов — объявите их в dependencies приложения: ${[...packages].sort().join(', ')}`,
        );
      }
    },
  };
}
