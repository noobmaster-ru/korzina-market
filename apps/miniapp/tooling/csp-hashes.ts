// Хеши инлайн-скриптов и стилей итогового index.html для CSP (PLAN §13.1).
// Заголовок собирает infra/docker/caddy/gen-csp.mjs при сборке образа caddy; контракт файла:
//   { "script-src": ["sha256-…"], "style-src": ["sha256-…"] }
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Plugin } from 'vite';

export const CSP_HASHES_FILE = 'csp-hashes.json';

export interface CspHashes {
  'script-src': string[];
  'style-src': string[];
}

const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi;
const STYLE_RE = /<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi;
const TAG_RE = /<[a-z][^>]*>/gi;

/** Браузер хеширует текст элемента после нормализации переводов строк парсером HTML. */
function cspHash(content: string): string {
  const normalized = content.replace(/\r\n?/g, '\n');
  return `sha256-${createHash('sha256').update(normalized, 'utf8').digest('base64')}`;
}

/**
 * Собирает sha256 всех инлайн-`<script>` (без `src`) и `<style>`.
 * Бросает ошибку на то, что хешами разрешить нельзя: атрибуты `style="…"` и обработчики
 * `on…="…"` потребовали бы `'unsafe-hashes'`, а §13.1 его не предусматривает.
 */
export function collectInlineHashes(html: string): CspHashes {
  const scripts = new Set<string>();
  const styles = new Set<string>();

  for (const [, attrs = '', body = ''] of html.matchAll(SCRIPT_RE)) {
    if (!/\ssrc\s*=/i.test(` ${attrs}`)) {
      scripts.add(cspHash(body));
    }
  }
  for (const [, body = ''] of html.matchAll(STYLE_RE)) {
    styles.add(cspHash(body));
  }

  // Атрибуты проверяем по разметке без содержимого скриптов и стилей.
  const markup = html.replace(SCRIPT_RE, '<script>').replace(STYLE_RE, '<style>');
  for (const [tag] of markup.matchAll(TAG_RE)) {
    const attr = /\s(style|on[a-z]+)\s*=/i.exec(tag);
    if (attr) {
      throw new Error(`CSP §13.1: инлайн-атрибут «${attr[1]}» в ${tag} не разрешается хешем`);
    }
  }

  return { 'script-src': [...scripts].sort(), 'style-src': [...styles].sort() };
}

/**
 * Vite-плагин: после записи сборки читает итоговый `index.html` с диска (то, что реально
 * отдаст Caddy) и кладёт рядом `csp-hashes.json`.
 */
export function cspHashes(): Plugin {
  return {
    name: 'tema:csp-hashes',
    apply: 'build',
    enforce: 'post',
    async writeBundle(options) {
      if (!options.dir) {
        this.error('csp-hashes: не задан каталог сборки');
      }
      const html = await readFile(join(options.dir, 'index.html'), 'utf8');
      const hashes = collectInlineHashes(html);
      if (hashes['script-src'].length === 0) {
        // Без шага 0 §5.2 нативная заглушка Telegram висит до загрузки бандла.
        this.error('csp-hashes: в index.html нет инлайн-скрипта шага 0 (§5.2)');
      }
      await writeFile(
        join(options.dir, CSP_HASHES_FILE),
        `${JSON.stringify(hashes, null, 2)}\n`,
        'utf8',
      );
    },
  };
}
