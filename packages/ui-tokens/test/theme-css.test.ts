import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderThemeCss } from '../scripts/theme-css.ts';
import {
  allTypeStyles,
  blurs,
  colors,
  exactRadii,
  gradients,
  radii,
  recipes,
  shadows,
  zIndex,
} from '../src/index.ts';

const themeCss = readFileSync(resolve(import.meta.dirname, '../src/theme.css'), 'utf8');

/** Тело блока `@theme static { … }` (до первой закрывающей скобки на нулевом отступе). */
function themeBody(): string {
  const start = themeCss.indexOf('@theme static {');
  const end = themeCss.indexOf('\n}\n', start);
  return themeCss.slice(start, end);
}

describe('src/theme.css', () => {
  it('совпадает с выводом генератора — иначе `pnpm --filter @tema/ui-tokens gen`', () => {
    expect(themeCss).toBe(renderThemeCss());
  });

  it('помечен как сгенерированный', () => {
    expect(themeCss.startsWith('/*\n * Сгенерировано')).toBe(true);
    expect(themeCss).toContain('pnpm --filter @tema/ui-tokens gen');
  });

  it('один @theme static со сбросом палитр Tailwind и --spacing: 1px', () => {
    expect(themeCss.match(/@theme\b/g)).toHaveLength(1);
    const body = themeBody();
    for (const namespace of ['color', 'shadow', 'inset-shadow', 'radius', 'text', 'font']) {
      expect(body).toContain(`--${namespace}-*: initial;`);
    }
    expect(body).toContain('--spacing: 1px;');
    expect(body).toContain(
      '--font-sans: -apple-system, BlinkMacSystemFont, system-ui, Roboto, "Segoe UI", sans-serif;',
    );
  });

  it('каждый токен — CSS-переменная в @theme', () => {
    const body = themeBody();
    const names = [
      ...Object.keys(colors).map((name) => `--color-${name}`),
      ...Object.keys(gradients).map((name) => `--gradient-${name}`),
      ...Object.keys(shadows).map((name) => `--shadow-${name}`),
      '--inset-shadow-bevel',
      ...Object.keys(blurs).map((name) => `--blur-${name}`),
      ...Object.keys(radii).map((name) => `--radius-${name}`),
      '--radius-pill',
      '--radius-round',
      ...Object.keys(exactRadii).map((name) => `--radius-${name}`),
      ...Object.keys(zIndex).map((name) => `--z-${name}`),
      '--ease-standard',
      '--transition-duration-press',
      '--animate-shimmer',
    ];
    for (const name of names) {
      expect(body, name).toMatch(new RegExp(`^  ${name.replace(/[*]/g, '\\*')}:`, 'm'));
    }
  });

  it('каждый градиент, рецепт, стиль текста и слой — утилита', () => {
    const utilities = new Set([...themeCss.matchAll(/^@utility ([\w-]+) \{/gm)].map((m) => m[1]));
    const expected = [
      ...Object.keys(gradients).map((name) => `bg-${name}`),
      ...Object.keys(recipes).map((name) => `recipe-${name}`),
      ...Object.keys(allTypeStyles).map((name) => `type-${name}`),
      ...Object.keys(zIndex).map((name) => `z-${name}`),
      'bevel',
      'trim-cap',
      'pressable',
      'skeleton',
    ];
    for (const name of expected) {
      expect(utilities.has(name), name).toBe(true);
    }
    expect(utilities.size).toBe(expected.length);
  });

  it('значения в CSS совпадают с токенами (hex в нижнем регистре, как у Biome)', () => {
    expect(themeCss).toContain('--color-accent: #1684fe;');
    expect(themeCss).toContain('--color-backdrop: rgba(15, 23, 42, 0.45);');
    expect(themeCss).toContain('--shadow-card: 0 15px 30px rgba(20, 40, 80, 0.08);');
    expect(themeCss).toContain('--inset-shadow-bevel: inset 0 -1px 0 var(--color-bevel-line);');
    expect(themeCss).toContain('--radius-22: 22px;');
    expect(themeCss).toContain('--z-nav: 40;');
    // Любой hex с заглавной буквой — ошибка генератора (Biome печатает нижний регистр).
    const hexes = [...themeCss.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => m[0]);
    expect(hexes.length).toBeGreaterThan(50);
    for (const hex of hexes) expect(hex).toBe(hex.toLowerCase());
  });

  it('рецепт собирает фон, рамку, inset-ободки, кольцо, свечение и цвет', () => {
    const recipe = (name: string) => {
      const match = themeCss.match(new RegExp(`@utility recipe-${name} \\{\\n([\\s\\S]*?)\\n\\}`));
      return match?.[1] ?? '';
    };
    expect(recipe('primary')).toContain('background-image: var(--gradient-primary);');
    expect(recipe('primary')).toContain(
      '@apply inset-shadow-[0_1px_0_rgba(255,255,255,0.5),0_-1px_0_#3c93ec] shadow-glow-tab;',
    );
    expect(recipe('cta')).toContain('border: 1px solid rgba(255, 255, 255, 0.7);');
    expect(recipe('cta')).toContain('background-origin: border-box;');
    expect(recipe('favorite-btn-active')).toContain(
      '@apply ring-4 ring-[rgba(254,79,120,0.14)] shadow-glow-favorite;',
    );
    expect(recipe('discount-red')).toContain('color: var(--color-discount-red-fg);');
    expect(recipe('discount-red')).toContain('text-shadow: 0 1px 0 rgba(120, 45, 25, 0.2);');
    expect(recipe('hot')).toContain('border: 1px solid #fdd096;');
  });

  it('стили текста: размер, вес, lh, трекинг, регистр, зачёркивание', () => {
    expect(themeCss).toContain(
      [
        '@utility type-label-caps {',
        '  font-size: 13px;',
        '  font-weight: 800;',
        '  line-height: 1;',
        '  letter-spacing: 0.05em;',
        '  text-transform: uppercase;',
        '}',
      ].join('\n'),
    );
    expect(themeCss).toContain(
      '@utility type-title-xl {\n  font-size: 23px;\n  font-weight: 900;\n  line-height: 24px;\n}',
    );
    expect(themeCss).toContain('  text-decoration-thickness: 2px;');
  });

  it('pressable и skeleton учитывают prefers-reduced-motion', () => {
    // Каждый блок — от `@utility` до закрывающей скобки на нулевом отступе, не до конца файла.
    const utilityBlock = (name: string) => {
      const start = themeCss.indexOf(`@utility ${name} {`);
      expect(start, name).toBeGreaterThanOrEqual(0);
      return themeCss.slice(start, themeCss.indexOf('\n}\n', start));
    };
    const pressable = utilityBlock('pressable');
    expect(pressable).toContain('scale: 0.97;');
    expect(pressable).toContain('filter: brightness(0.96);');
    expect(pressable).toContain(
      [
        '  @media (prefers-reduced-motion: reduce) {',
        '    &:active:not(:disabled, [aria-disabled="true"]) {',
        '      scale: none;',
      ].join('\n'),
    );
    expect(themeCss).toContain('--transition-duration-press: 120ms;');
    const skeleton = utilityBlock('skeleton');
    expect(skeleton).toContain('@media (prefers-reduced-motion: reduce)');
    expect(skeleton).toContain('animation: none;');
  });
});
