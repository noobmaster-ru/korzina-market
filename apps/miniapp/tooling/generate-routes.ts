// Генерирует src/routeTree.gen.ts без запуска сборки: файл в .gitignore, а tsc без него
// не проверит маршруты. Плагин TanStack Router строит дерево в хуке configResolved,
// поэтому достаточно разрешить конфиг Vite — отдельный @tanstack/router-cli не нужен.
import { resolve } from 'node:path';
import { resolveConfig } from 'vite';

await resolveConfig({ root: resolve(import.meta.dirname, '..') }, 'build');
