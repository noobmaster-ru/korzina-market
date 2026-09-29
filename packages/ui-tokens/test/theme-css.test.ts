import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { renderThemeCss } from '../scripts/theme-css.ts';
import {
  allTypeStyles,
  blurs,
  colors,
  dropShadows,
  durations,
  exactRadii,
  gradients,
  insetShadows,
  masks,
  type Recipe,
  radii,
  recipes,
  shadows,
  zIndex,
} from '../src/index.ts';

const themeCss = readFileSync(resolve(import.meta.dirname, '../src/theme.css'), 'utf8');

/** Тело блока `@theme static { … }` или `@theme inline { … }` (до скобки на нулевом отступе). */
function themeBody(kind: 'static' | 'inline' = 'static'): string {
  const start = themeCss.indexOf(`@theme ${kind} {`);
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

  it('@theme static со сбросом палитр Tailwind и --spacing: 1px, тени — в @theme inline', () => {
    expect(themeCss.match(/@theme\b.*\{/g)).toEqual(['@theme static {', '@theme inline {']);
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
      ...Object.keys(dropShadows).map((name) => `--drop-shadow-${name}`),
      ...Object.keys(durations).map((name) => `--transition-duration-${name}`),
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

  it('тени и inset-ободки — в @theme inline: утилиты из значений, в :root их нет', () => {
    const body = themeBody('inline');
    const names = [
      ...Object.keys(shadows).map((name) => `--shadow-${name}`),
      '--inset-shadow-bevel',
      ...Object.keys(insetShadows).map((name) => `--inset-shadow-${name}`),
    ];
    for (const name of names) {
      expect(body, name).toMatch(new RegExp(`^  ${name}:`, 'm'));
      expect(themeBody(), name).not.toMatch(new RegExp(`^  ${name}:`, 'm'));
    }
  });

  it('слабые Android (data-perf="low"): свечения и размытия сняты, остальные тени — нет', () => {
    const rule = (property: string) => {
      const match = themeCss.match(
        new RegExp(`:root\\[data-perf="low"\\]\\s*:is\\(([^)]*)\\)\\s*\\{\\n\\s*${property}`),
      );
      return new Set((match?.[1] ?? '').split(',').map((name) => name.trim()));
    };
    const glows = rule('--tw-shadow: 0 0 #0000;');
    for (const name of Object.keys(shadows)) {
      expect(glows.has(`.shadow-${name}`), name).toBe(name.startsWith('glow-'));
    }
    for (const [name, recipe] of Object.entries(recipes) as [string, Recipe][]) {
      const glowing = recipe.shadow?.startsWith('glow-') ?? false;
      expect(glows.has(`.recipe-${name}`), name).toBe(glowing);
    }
    const blurred = rule('-webkit-backdrop-filter: none;');
    for (const name of Object.keys(blurs)) {
      expect(blurred.has(`.backdrop-blur-${name}`), name).toBe(true);
    }
  });

  it('каждый градиент, рецепт, стиль текста и слой — утилита', () => {
    const utilities = new Set([...themeCss.matchAll(/^@utility ([\w-]+) \{/gm)].map((m) => m[1]));
    const expected = [
      ...Object.keys(gradients).map((name) => `bg-${name}`),
      ...Object.keys(recipes).map((name) => `recipe-${name}`),
      ...Object.keys(allTypeStyles).map((name) => `type-${name}`),
      ...Object.entries(allTypeStyles)
        .filter(([, style]) => 'accentWeight' in style)
        .map(([name]) => `type-${name}-accent`),
      ...Object.keys(zIndex).map((name) => `z-${name}`),
      ...Object.keys(masks).map((name) => `mask-${name}`),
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
    expect(themeCss).toContain(
      '--inset-shadow-section-bevel: inset 0 -1px 0 var(--color-section-bevel-line);',
    );
    expect(themeCss).toContain('--transition-duration-accordion: 250ms;');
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
      '@apply inset-shadow-[0_1px_0_rgba(255,255,255,0.5),0_-1px_0_rgba(100,140,195,0.25)] shadow-glow-tab;',
    );
    expect(recipe('primary')).toContain('text-shadow: 0 1px 0 rgba(15, 85, 180, 0.2);');
    expect(recipe('choice-chip')).toContain('border-color: #fafbfd #fefeff #fcfcfd #fafcfd;');
    expect(recipe('choice-chip')).toContain('background-origin: border-box;');
    expect(recipe('cta')).toContain('border: 1px solid rgba(255, 255, 255, 0.7);');
    expect(recipe('cta')).toContain('background-origin: border-box;');
    expect(recipe('favorite-btn-active')).toContain(
      '@apply inset-shadow-[0_-1px_0_#fec7d2] ring-4 ring-[rgba(254,79,120,0.14)] shadow-glow-favorite;',
    );
    expect(recipe('discount-red')).toContain('color: var(--color-discount-red-fg);');
    expect(recipe('discount-red')).toContain('text-shadow: 0 1px 0 rgba(120, 45, 25, 0.2);');
    expect(recipe('hot')).toContain('border: 1px solid #fdd096;');
  });

  it('стили текста: размер, вес, lh, трекинг, регистр, зачёркивание', () => {
    // Размер, вес и трекинг — через переменные калибровки рендера стенда с фолбэком на токен.
    expect(themeCss).toContain(
      [
        '@utility type-label-caps {',
        '  font-size: var(--type-label-caps-size, 12px);',
        '  font-weight: var(--type-label-caps-weight, 800);',
        '  line-height: 1;',
        '  letter-spacing: var(--type-label-caps-tracking, 0.15px);',
        '  text-transform: uppercase;',
        '}',
      ].join('\n'),
    );
    expect(themeCss).toContain(
      [
        '@utility type-title-xl {',
        '  font-size: var(--type-title-xl-size, 23px);',
        '  font-weight: var(--type-title-xl-weight, 900);',
        '  line-height: 24px;',
        '  letter-spacing: var(--type-title-xl-tracking, normal);',
        '}',
      ].join('\n'),
    );
    expect(themeCss).toContain(
      '@utility type-list-lg-accent {\n  font-weight: var(--type-list-lg-accent-weight, 800);\n}',
    );
    expect(themeCss).toContain('  text-decoration-thickness: 2px;');
  });

  it('калибровка рендера стенда в theme.css не задаётся — только читается', () => {
    // Значения `--type-*` задаёт packages/ui/src/styles.css; в теме — ни одного объявления.
    expect(themeCss).not.toMatch(/^\s*--type-[\w-]+\s*:/m);
    expect(themeCss).not.toContain('data-render-calibration');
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
