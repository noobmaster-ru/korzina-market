// Пишет src/theme.css из токенов: `pnpm --filter @tema/ui-tokens gen`.
// С флагом --check ничего не пишет и падает, если файл устарел (то же проверяет тест).
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderThemeCss } from './theme-css.ts';

const target = resolve(import.meta.dirname, '../src/theme.css');
const next = renderThemeCss();

let current: string | undefined;
try {
  current = readFileSync(target, 'utf8');
} catch {
  current = undefined;
}

if (process.argv.includes('--check')) {
  if (current !== next) {
    console.error('src/theme.css устарел: pnpm --filter @tema/ui-tokens gen');
    process.exit(1);
  }
  console.log('src/theme.css актуален');
} else if (current === next) {
  console.log('src/theme.css без изменений');
} else {
  writeFileSync(target, next);
  console.log('src/theme.css обновлён');
}
