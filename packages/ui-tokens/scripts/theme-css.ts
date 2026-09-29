// Сборка src/theme.css из токенов src/*.ts. Чистая функция без ввода-вывода: её вызывают
// scripts/generate-css.ts (запись файла) и test/theme-css.test.ts (файл актуален).
//
// Вывод сразу в формате Biome (hex в нижнем регистре, длинные списки значений — по строке
// на слой), чтобы `biome check` проходил без --write, а сгенерированный файл не расходился
// с отформатированным.

import {
  allTypeStyles,
  bevel,
  blurs,
  capTrim,
  colors,
  dropShadows,
  durations,
  easing,
  exactRadii,
  fontFamily,
  type GradientToken,
  gradientLayers,
  gradients,
  insetShadows,
  masks,
  press,
  type Recipe,
  radii,
  radiusPill,
  radiusRound,
  recipes,
  shadows,
  shimmer,
  spacingUnit,
  type TypeStyle,
  zIndex,
} from '../src/index.ts';

const LINE_WIDTH = 100;

/** Пространства имён Tailwind, которые сбрасываем: остаются только токены §12. */
const RESET_NAMESPACES = [
  'color',
  'shadow',
  'inset-shadow',
  'drop-shadow',
  'text-shadow',
  'radius',
  'text',
  'font',
  'leading',
  'tracking',
  'ease',
  'animate',
  'blur',
] as const;

/** Hex в нижнем регистре — так их печатает форматтер Biome. */
function css(value: string): string {
  return value.replace(/#[0-9a-f]{3,8}\b/gi, (hex) => hex.toLowerCase());
}

/** Делит значение по запятым верхнего уровня (вне скобок). */
function splitTopLevel(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === '(') depth++;
    else if (char === ')') depth--;
    else if (char === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

/**
 * Объявление с отступом, как печатает Biome, если строка длиннее LINE_WIDTH:
 * - список через запятую — целиком на следующей строке, а если и так не влезает — по элементу
 *   на строку;
 * - одна функция (`linear-gradient(…)`) — по аргументу на строку.
 */
function decl(indent: string, property: string, value: string): string {
  const formatted = css(value);
  const line = `${indent}${property}: ${formatted};`;
  if (line.length <= LINE_WIDTH) return line;
  const inner = `${indent}  `;
  const parts = splitTopLevel(formatted);
  if (parts.length >= 2) {
    const next = `${inner}${formatted};`;
    if (next.length <= LINE_WIDTH) return `${indent}${property}:\n${next}`;
    return [
      `${indent}${property}:`,
      ...parts.map((part, i) => `${inner}${part}${i === parts.length - 1 ? ';' : ','}`),
    ].join('\n');
  }
  const fn = /^([\w-]+)\((.*)\)$/s.exec(formatted);
  if (!fn) return line;
  const args = splitTopLevel(fn[2] ?? '');
  return [
    `${indent}${property}: ${fn[1]}(`,
    ...args.map((arg, i) => `${inner}${arg}${i === args.length - 1 ? '' : ','}`),
    `${indent});`,
  ].join('\n');
}

/** Значение для произвольной утилиты Tailwind: пробелы → `_`, без пробелов после запятых. */
function arbitrary(value: string): string {
  return css(value).replace(/,\s+/g, ',').replace(/\s+/g, '_');
}

/** Блок `header { … }`; закрывающая скобка — с отступом заголовка. */
function block(header: string, body: readonly string[]): string {
  const indent = /^\s*/.exec(header)?.[0] ?? '';
  return [`${header} {`, ...body, `${indent}}`].join('\n');
}

function comment(indent: string, text: string): string {
  return `${indent}/* ${text} */`;
}

function px(value: number): string {
  return `${value}px`;
}

function themeBlock(): string {
  const i = '  ';
  const lines: string[] = [];
  const section = (title: string) => {
    if (lines.length > 0) lines.push('');
    lines.push(comment(i, title));
  };

  section('Сброс стандартных палитр Tailwind: остаются только токены PLAN §12');
  for (const namespace of RESET_NAMESPACES) {
    lines.push(`${i}--${namespace}-*: initial;`);
  }

  section('§12.4: шкала Tailwind в CSS px — `w-358 h-60 px-16 gap-8`, дробные — `h-[51.33px]`');
  lines.push(decl(i, '--spacing', spacingUnit));

  section('§12.3: системный шрифт, 0 байт загрузки');
  lines.push(decl(i, '--font-sans', fontFamily.sans.join(', ')));

  section('§12.1: цвета → bg-*, text-*, border-*, fill-*, stroke-*, ring-*');
  for (const [name, value] of Object.entries(colors)) {
    lines.push(decl(i, `--color-${name}`, value));
  }

  section('§12.1: градиенты со всеми слоями (блик сверху) → bg-<имя>');
  for (const [name, token] of Object.entries(gradients) as [string, GradientToken][]) {
    lines.push(decl(i, `--gradient-${name}`, gradientLayers(token).join(', ')));
  }

  section('§12.2: тени глифов → drop-shadow-* (тени и свечения — в @theme inline ниже)');
  for (const [name, value] of Object.entries(dropShadows)) {
    lines.push(decl(i, `--drop-shadow-${name}`, value));
  }

  section('§12.1: размытия → backdrop-blur-*');
  for (const [name, value] of Object.entries(blurs)) {
    lines.push(decl(i, `--blur-${name}`, px(value)));
  }

  section('§12.4: радиусы → rounded-*; точные значения вне шкалы — по имени');
  for (const [name, token] of Object.entries(radii)) {
    lines.push(decl(i, `--radius-${name}`, px(token.value)));
  }
  lines.push(decl(i, '--radius-pill', radiusPill));
  lines.push(decl(i, '--radius-round', radiusRound));
  for (const [name, value] of Object.entries(exactRadii)) {
    lines.push(decl(i, `--radius-${name}`, px(value)));
  }

  section('§5.1: слои → z-*');
  for (const [name, value] of Object.entries(zIndex)) {
    lines.push(decl(i, `--z-${name}`, String(value)));
  }

  section('§12.7: motion → ease-standard, duration-press / duration-<имя>, animate-shimmer');
  lines.push(decl(i, '--ease-standard', easing.standard));
  lines.push(decl(i, '--transition-duration-press', `${press.durationMs}ms`));
  for (const [name, value] of Object.entries(durations)) {
    lines.push(decl(i, `--transition-duration-${name}`, `${value}ms`));
  }
  lines.push(
    decl(i, '--animate-shimmer', `shimmer ${shimmer.durationMs}ms ${shimmer.timing} infinite`),
  );
  lines.push('');
  lines.push(
    block(`${i}@keyframes shimmer`, [
      block(`${i}${i}from`, [`${i}${i}${i}background-position: 150% 0;`]),
      block(`${i}${i}to`, [`${i}${i}${i}background-position: -50% 0;`]),
    ]),
  );

  return block('@theme static', lines);
}

/**
 * Тени и inset-ободки — `@theme inline`, а не `static`: утилиты `shadow-*` и `inset-shadow-*`
 * Tailwind собирает из значения (подставляет цвет тени), переменные `--shadow-*` в `:root` никто
 * не читает. Без них CSS меньше на ≈ 0,4 КБ gz (PLAN §5.3, этап 3.9), утилиты — те же.
 */
function shadowThemeBlock(): string {
  const i = '  ';
  const lines = [comment(i, '§12.2: тени и свечения → shadow-*; фаска → inset-shadow-bevel')];
  for (const [name, value] of Object.entries(shadows)) {
    lines.push(decl(i, `--shadow-${name}`, value));
  }
  lines.push(
    decl(
      i,
      '--inset-shadow-bevel',
      `inset 0 ${px(bevel.insetLine.offsetY)} 0 var(--color-${bevel.insetLine.color})`,
    ),
  );
  for (const [name, value] of Object.entries(insetShadows)) {
    const layers = splitTopLevel(value).map((layer) => `inset ${layer}`);
    lines.push(decl(i, `--inset-shadow-${name}`, layers.join(', ')));
  }
  return block('@theme inline', lines);
}

function baseLayer(): string {
  return block('@layer base', [block('  html', ['    -webkit-font-smoothing: antialiased;'])]);
}

function utility(name: string, body: readonly string[]): string {
  return block(`@utility ${name}`, body);
}

/** Утилиты градиентов: `bg-<имя>` (имена не пересекаются с цветами — проверяет тест). */
function gradientUtilities(): string[] {
  return Object.keys(gradients).map((name) =>
    utility(`bg-${name}`, [`  background-image: var(--gradient-${name});`]),
  );
}

function recipeUtility(name: string, recipe: Recipe): string {
  const body = [`  background-image: var(--gradient-${recipe.gradient});`];
  if (recipe.border) {
    body.push('  background-origin: border-box;');
    body.push(decl('  ', 'border', `1px solid ${recipe.border}`));
  }
  if (recipe.borderSides) {
    const { top, right, bottom, left } = recipe.borderSides;
    body.push('  background-origin: border-box;');
    body.push('  border-width: 1px;');
    body.push('  border-style: solid;');
    body.push(decl('  ', 'border-color', `${top} ${right} ${bottom} ${left}`));
  }
  if (recipe.color) {
    body.push(`  color: var(--color-${recipe.color});`);
  }
  if (recipe.textShadow) {
    body.push(decl('  ', 'text-shadow', recipe.textShadow));
  }
  const apply: string[] = [];
  if (recipe.inset) {
    apply.push(`inset-shadow-[${recipe.inset.map(arbitrary).join(',')}]`);
  }
  if (recipe.ring) {
    apply.push(`ring-${recipe.ring.width}`, `ring-[${arbitrary(recipe.ring.color)}]`);
  }
  if (recipe.shadow) {
    apply.push(`shadow-${recipe.shadow}`);
  }
  if (apply.length > 0) {
    body.push(`  @apply ${apply.join(' ')};`);
  }
  return utility(`recipe-${name}`, body);
}

/** Маски прозрачности: `mask-<имя>` (переменные внутри задаёт компонент). */
function maskUtilities(): string[] {
  return Object.entries(masks).map(([name, token]) =>
    utility(`mask-${name}`, [decl('  ', 'mask-image', token.image)]),
  );
}

function bevelUtility(): string {
  return utility('bevel', [
    decl('  ', 'border', `${px(bevel.border.width)} solid var(--color-${bevel.border.color})`),
    '  background-origin: border-box;',
    '  @apply inset-shadow-bevel;',
  ]);
}

/**
 * Переменная калибровки рендера стиля (`--type-<стиль>-<свойство>`). Значения задаёт только стенд
 * (packages/ui/src/styles.css, компенсация Chrome на macOS ↔ WebKit на iOS, PLAN §12.3); в
 * приложении переменных нет и действует фолбэк — значение токена.
 */
export function calibrationVar(
  name: string,
  prop: 'size' | 'weight' | 'tracking' | 'accent-weight',
) {
  return `--type-${name}-${prop}`;
}

function calibrated(
  name: string,
  prop: Parameters<typeof calibrationVar>[1],
  value: string,
): string {
  return `var(${calibrationVar(name, prop)}, ${value})`;
}

function typeUtility(name: string, style: TypeStyle): string {
  const body = [
    `  font-size: ${calibrated(name, 'size', px(style.size))};`,
    `  font-weight: ${calibrated(name, 'weight', String(style.weight))};`,
    `  line-height: ${style.lineHeight};`,
    `  letter-spacing: ${calibrated(name, 'tracking', style.letterSpacing ?? 'normal')};`,
  ];
  if (style.uppercase) body.push('  text-transform: uppercase;');
  if (style.lineThrough) {
    body.push('  text-decoration-line: line-through;');
    body.push(`  text-decoration-thickness: ${px(style.lineThrough.thickness)};`);
  }
  return utility(`type-${name}`, body);
}

/** Акцентная часть стиля (`list-lg`: «Все товары») — только вес, остальное — от `type-<имя>`. */
function typeAccentUtility(name: string, weight: number): string {
  return utility(`type-${name}-accent`, [
    `  font-weight: ${calibrated(name, 'accent-weight', String(weight))};`,
  ]);
}

function typeUtilities(): string[] {
  return Object.entries(allTypeStyles).flatMap(([name, style]: [string, TypeStyle]) => [
    typeUtility(name, style),
    ...(style.accentWeight ? [typeAccentUtility(name, style.accentWeight)] : []),
  ]);
}

function zUtilities(): string[] {
  return Object.keys(zIndex).map((name) => utility(`z-${name}`, [`  z-index: var(--z-${name});`]));
}

function pressableUtility(): string {
  const active = '&:active:not(:disabled, [aria-disabled="true"])';
  return utility('pressable', [
    '  transition-property: scale, filter;',
    '  transition-duration: var(--transition-duration-press);',
    '  transition-timing-function: var(--ease-standard);',
    block(`  ${active}`, [
      `    scale: ${press.scale};`,
      `    filter: brightness(${press.brightness});`,
    ]),
    block('  @media (prefers-reduced-motion: reduce)', [
      block(`    ${active}`, ['      scale: none;']),
    ]),
  ]);
}

function skeletonUtility(): string {
  return utility('skeleton', [
    '  background-color: var(--color-skeleton);',
    '  background-image: var(--gradient-shimmer);',
    '  background-size: 200% 100%;',
    '  animation: var(--animate-shimmer);',
    block('  @media (prefers-reduced-motion: reduce)', [
      '    animation: none;',
      '    background-image: none;',
    ]),
  ]);
}

/**
 * §5.3: на слабых Android (`Telegram-Android/… LOW` в UA; приложение ставит `data-perf="low"` на
 * <html>) — без свечений и размытия подложки шторки. Правила вне слоёв: сильнее утилит Tailwind.
 * Свечение снимается слотом `--tw-shadow`, inset-ободки и фаска остаются.
 */
function lowEndRules(): string {
  const glows = [
    ...Object.keys(shadows)
      .filter((name) => name.startsWith('glow-'))
      .map((name) => `.shadow-${name}`),
    ...(Object.entries(recipes) as [string, Recipe][])
      .filter(([, recipe]) => recipe.shadow?.startsWith('glow-'))
      .map(([name]) => `.recipe-${name}`),
  ];
  const blurred = Object.keys(blurs).map((name) => `.backdrop-blur-${name}`);
  return [
    block(lowEnd(glows), ['  --tw-shadow: 0 0 #0000;']),
    block(lowEnd(blurred), ['  -webkit-backdrop-filter: none;', '  backdrop-filter: none;']),
  ].join('\n\n');
}

/** Селектор `:root[data-perf="low"] :is(…)`; длинный список — по строке на класс, как у Biome. */
function lowEnd(classes: readonly string[]): string {
  const root = ':root[data-perf="low"]';
  const line = `${root} :is(${classes.join(', ')})`;
  if (line.length + 2 <= LINE_WIDTH) return line;
  return [
    root,
    ':is(',
    ...classes.map((name, i) => `  ${name}${i < classes.length - 1 ? ',' : ''}`),
    ')',
  ].join('\n');
}

const HEADER = `/*
 * Сгенерировано из packages/ui-tokens/src — не править руками: pnpm --filter @tema/ui-tokens gen.
 * Токены PLAN §12 (слои — §5.1) для Tailwind 4. Приложение подключает их через вход пакета ui
 * (он же добавляет @source на компоненты, свой @source в стилях приложения не нужен):
 *   @import "tailwindcss";
 *   @import "@tema/ui/tailwind.css";
 * Стенд packages/ui — src/styles.css. Таблица «токен → переменная → утилита» — README пакета.
 */`;

/** Полный текст src/theme.css. */
export function renderThemeCss(): string {
  const parts: string[] = [
    HEADER,
    themeBlock(),
    shadowThemeBlock(),
    baseLayer(),
    '/* §12.1: градиенты — только фон, все слои */',
    ...gradientUtilities(),
    '/* §12.1: рецепты — фон, рамка, inset-ободки, кольцо, свечение, цвет и тень текста */',
    ...Object.entries(recipes).map(([name, recipe]) => recipeUtility(name, recipe)),
    '/* §12.2: фаска — рамка 1px белая + линия inset снизу; тень отдельно: `bevel shadow-card` */',
    bevelUtility(),
    '/* §12.3: стили текста (цвет — отдельно, text-*); var(--type-*) — калибровка рендера стенда */',
    ...typeUtilities(),
    '/* Маски прозрачности по замерам (в PLAN §12 их нет) */',
    ...maskUtilities(),
    '/* §12.3: отступы до cap-height не зависят от платформы (iOS 18.2+, Chrome 133+) */',
    utility('trim-cap', [`  text-box: ${capTrim};`]),
    '/* §5.1: слои */',
    ...zUtilities(),
    '/* §12.7: pressed — scale(.97) + brightness(.96), 120 мс; при reduced motion без scale */',
    pressableUtility(),
    '/* §12.1, §12.7: скелетон с шиммером; при reduced motion — статичный */',
    skeletonUtility(),
    '/* §5.3: слабые Android (data-perf="low") — без свечений и размытия шторки */',
    lowEndRules(),
  ];
  return `${parts.join('\n\n')}\n`;
}
