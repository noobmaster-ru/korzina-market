import { describe, expect, it } from 'vitest';
import {
  allTypeStyles,
  bevel,
  blurs,
  brandColors,
  colorAlternatives,
  colors,
  componentColors,
  DEFAULT_LINE_HEIGHT,
  discountRedThreshold,
  dropShadows,
  durations,
  exactRadii,
  fontFamily,
  gradientLayers,
  gradients,
  iconStroke,
  icons,
  insetShadows,
  layout,
  masks,
  measuredColors,
  noAccessColors,
  pageGutters,
  photoDots,
  press,
  radii,
  radiusPill,
  radiusRound,
  recipes,
  secondBatchColors,
  secondBatchTypeStyles,
  shadows,
  sizes,
  spacingScale,
  spacingUnit,
  surfaceColors,
  textColors,
  thirdBatchColors,
  thirdBatchTypeStyles,
  typeStyles,
  viewport,
  zIndex,
} from '../src/index.ts';

const HEX = /^#[0-9A-F]{6}$/;
const RGBA = /^rgba\((\d{1,3}), (\d{1,3}), (\d{1,3}), (0|1|0\.\d+)\)$/;

function isColor(value: string): boolean {
  if (HEX.test(value)) return true;
  const match = RGBA.exec(value);
  return match?.slice(1, 4).every((channel) => Number(channel) <= 255) ?? false;
}

/** Цвета внутри CSS-значения: hex и rgba(). */
function colorsIn(value: string): string[] {
  return value.match(/#[0-9A-Fa-f]+\b|rgba\([^)]*\)/g) ?? [];
}

function balanced(value: string): boolean {
  let depth = 0;
  for (const char of value) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}

describe('цвета §12.1', () => {
  it('формат: #RRGGBB в верхнем регистре (как в PLAN) или rgba(r, g, b, a)', () => {
    for (const [name, value] of Object.entries(colors)) {
      expect(isColor(value), `${name}: ${value}`).toBe(true);
    }
    for (const [name, values] of Object.entries(colorAlternatives)) {
      for (const value of values) {
        expect(isColor(value), `${name}: ${value}`).toBe(true);
      }
    }
  });

  it('группы не пересекаются: имя токена — ровно в одной таблице PLAN', () => {
    const groups = [
      brandColors,
      surfaceColors,
      textColors,
      secondBatchColors,
      noAccessColors,
      thirdBatchColors,
      componentColors,
      measuredColors,
    ];
    const names = groups.flatMap((group) => Object.keys(group));
    expect(new Set(names).size).toBe(names.length);
  });

  it('бренд и акценты', () => {
    expect(colors['tg-header']).toBe('#8CFF8C');
    expect(colors['brand-blue']).toBe('#0A80FB');
    expect(colors['hero-decor']).toBe('#2F92FE');
    expect(colors['brand-lime']).toBe('#B0FC73');
    expect(colors.accent).toBe('#1684FE');
    expect(colors['accent-text']).toBe('#096FE8');
    expect(colors['hero-counter-fg']).toBe('#2A90FD');
    expect(colors['important-bg']).toBe('#202A36');
    expect(colors['important-fg']).toBe('#FEF06B');
  });

  it('поверхности и линии', () => {
    expect(colors['surface-soft']).toBe('#FCFDFD');
    expect(colors['price-card-bg']).toBe('#F7F8F9');
    expect(colors.backdrop).toBe('rgba(15, 23, 42, 0.45)');
    expect(colors.skeleton).toBe('#DCE1E8');
    expect(colors.iconbox).toBe('#E5F0FD');
    expect(colors['segment-border']).toBe('#D8DFE8');
    expect(colors['chip-tg-fg']).toBe('#1687BD');
    expect(colors.divider).toBe('#EAECF0');
    expect(colors['bevel-line']).toBe('#EEF1F6');
    expect(colors['border-gallery']).toBe('#F3F7FB');
    expect(colors['sheet-handle']).toBe('#A7B2BE');
    // `heart-btn-bg` и `fav-glass-bg` §12.1 по замеру — стекло `heart-btn-glass`, токенов нет.
    expect(colors).not.toHaveProperty(['heart-btn-bg']);
    expect(colors['dots-inactive']).toBe('rgba(255, 255, 255, 0.7)');
    // Замеры, расходящиеся с PLAN (см. JSDoc): 9296, 9318.
    expect(colors['segment-track']).toBe('#E6EDF5');
    expect(colors['dots-pill-bg']).toBe('rgba(0, 0, 0, 0.07)');
  });

  it('текст и иконки, альтернативные замеры сохранены', () => {
    expect(colors['text-strong']).toBe('#182232');
    expect(colors['text-primary']).toBe('#202A36');
    expect(colors['text-tile']).toBe('#111827');
    expect(colors['text-body']).toBe('#2B3440');
    expect(colors['text-muted-strong']).toBe('#52606F');
    expect(colors['text-subtle']).toBe('#8A949B');
    expect(colors['text-placeholder']).toBe('#AAB2BB');
    expect(colors['icon-nav']).toBe('#353E4C');
    expect(colors['icon-chevron']).toBe('#98A3AF');
    expect(colorAlternatives['text-strong']).toEqual(['#1A2433']);
    expect(colorAlternatives['text-subtle']).toEqual(['#89939A', '#8A8D98']);
  });

  it('вторая партия (9305–9322)', () => {
    expect(colors.favorite).toBe('#FE4F78');
    expect(colors['success-fg']).toBe('#13835A');
    expect(colors['btn-neutral-bg']).toBe('#E3EAF3');
    expect(colors['note-fg']).toBe('#526173');
    expect(colors['text-value']).toBe('#263244');
    expect(colors['divider-sheet']).toBe('#E3E5EA');
    // Полупрозрачный по замеру 9305 (в PLAN `#E8ECF1`).
    expect(colors['divider-settings']).toBe('rgba(20, 40, 80, 0.08)');
    expect(colors['text-answer']).toBe('#657284');
    expect(colors['text-filter-title']).toBe('#1E2A38');
    expect(colors['choice-chip-fg']).toBe('#1F2C3A');
    expect(colors['heart-icon']).toBe('#1D2A38');
    expect(colors['price-fg']).toBe('#192433');
    // Замер 9318 (в PLAN ≈rgba(82,96,111,.7)): глиф и линия — одна основа.
    expect(colors['price-old']).toBe('rgba(84, 93, 103, 0.7)');
    expect(colors['radio-on']).toBe('#1684FF');
  });

  it('замеры этапа 2.2 вне таблиц PLAN', () => {
    expect(measuredColors['icon-search-field']).toBe('#98A2AA');
    expect(measuredColors['label-chip-fg']).toBe(colorAlternatives['text-subtle'][1]);
    expect(measuredColors['text-body-notice']).toBe(colorAlternatives['text-body'][0]);
    expect(measuredColors['rate-fg']).toBe(colorAlternatives['text-muted'][0]);
    expect(measuredColors['price-old-strike']).toBe('rgba(84, 93, 103, 0.64)');
    expect(measuredColors['glass-bevel-line']).toBe('rgba(0, 0, 0, 0.045)');
    expect(measuredColors['carousel-edge-fade']).toBe('rgba(0, 0, 0, 0.35)');
    for (const name of Object.keys(measuredColors)) expect(colors, name).toHaveProperty([name]);
  });

  it('режим без доступа (9325–9328)', () => {
    expect(colors['subscribe-title']).toBe('#172131');
    expect(colors['subscribe-text']).toBe('#303946');
    expect(colors['hot-card-bg']).toBe('#FDFDFE');
    expect(colors).not.toHaveProperty(['fav-glass-bg']);
    expect(colors['chip-inactive-bg']).toBe('#EDF0F4');
    expect(colors['chip-inactive-fg']).toBe('#697687');
    expect(colors['text-state-desc']).toBe('#627082');
  });
});

describe('градиенты и рецепты §12.1', () => {
  it('каждый слой — CSS-градиент с валидными цветами и закрытыми скобками', () => {
    for (const [name, token] of Object.entries(gradients)) {
      for (const layer of gradientLayers(token)) {
        expect(layer, name).toMatch(/^(linear|radial)-gradient\(/);
        expect(balanced(layer), name).toBe(true);
        for (const color of colorsIn(layer)) {
          expect(isColor(color), `${name}: ${color}`).toBe(true);
        }
      }
    }
  });

  it('имена градиентов не совпадают с цветами: `bg-<имя>` однозначна', () => {
    for (const name of Object.keys(gradients)) {
      expect(colors, name).not.toHaveProperty([name]);
    }
  });

  it('ключевые значения по PLAN', () => {
    expect(gradients.page.base).toBe(
      'linear-gradient(180deg, #F8FAFE, #F3F6FB 30%, #F1F4FA 45%, #EEF2F8 70%, #EDF1F7)',
    );
    expect(gradients.note.base).toBe('linear-gradient(180deg, #F2F4F7, #F7F9FB)');
    expect(gradients['info-plaque'].base).toBe('linear-gradient(90deg, #E8EEF6, #E3EBF5)');
    expect(discountRedThreshold).toBe(50);
  });

  it('замеры, расходящиеся с PLAN (скрины и rmse — в JSDoc gradients.ts)', () => {
    // Стеклянные элементы — ≈145deg, а не 90/180deg.
    expect(gradients['nav-active'].base).toBe('linear-gradient(145deg, #3E9CFE, #1476F3)');
    expect(gradients.badge.base).toBe('linear-gradient(145deg, #389EFF, #0E6EF3)');
    expect(gradients['tab-inactive'].base).toBe('linear-gradient(145deg, #FFFFFE, #E2F0FD)');
    expect(gradients.notice.base).toBe('linear-gradient(145deg, #FFFAD2, #FEF4B6 35%, #FFEA84)');
    expect(gradients['button-primary'].base).toBe('linear-gradient(145deg, #2593FE, #1179F8)');
    expect(gradients['button-primary']).not.toHaveProperty('highlight');
    expect(gradients.cta.base).toBe('linear-gradient(145deg, #2693FE, #1179F8)');
    expect(gradients['filter-card'].base).toBe('linear-gradient(165deg, #FDFEFF, #F0F4F9)');
    expect(gradients['hot-badge-lg'].base).toBe('linear-gradient(90deg, #FED13B, #FE3F21)');
    // Бейджи: 135deg, пятно слева сверху одной геометрии.
    expect(gradients.hot.base).toBe('linear-gradient(135deg, #FDD649, #FD7636 50%, #ED4A51)');
    expect(gradients['discount-red'].base).toBe(
      'linear-gradient(135deg, #FE7558, #F2524C 50%, #E63041)',
    );
    for (const name of ['hot', 'discount-lime', 'discount-red'] as const) {
      expect(gradients[name].highlight).toMatch(/^radial-gradient\(22% 50% at 28% 17%, /);
    }
    // Блик таба — пятно и полоса (два слоя); база — пять стопов (замер 9295).
    expect(gradients.primary.highlight.match(/radial-gradient/g)).toHaveLength(2);
    expect(gradients.primary.base).toBe(
      'linear-gradient(90deg, #2A9AFD, #3A9DFE 25%, #248FFD 50%, #2E92FA 75%, #147DFA)',
    );
    // Этап 2.2: диагональная заливка нав-бара, полупрозрачная шторка, стекло ♡, чипы шторки.
    // Этап 3: α бара 0,975 — по тексту под баром [9298, 9299].
    expect(gradients.nav.base).toBe(
      'linear-gradient(to bottom right, rgba(255, 255, 255, 0.975), rgba(248, 251, 255, 0.975))',
    );
    expect(gradients.sheet.base).toMatch(/^linear-gradient\(180deg, rgba\(248, 248, 249, 0\.97\)/);
    expect(gradients['favorite-btn-active'].base).toBe(
      'linear-gradient(155deg, #FFFFFF 20%, #FDCAD5)',
    );
    expect(gradients['heart-btn-glass'].base).toBe(
      'linear-gradient(160deg, #FFFFFF 10%, rgba(228, 243, 255, 0.56))',
    );
    expect(gradients['choice-chip'].base).toBe('linear-gradient(147deg, #FCFDFE, #EEF4FB)');
    expect(gradients['label-chip'].base).toBe('linear-gradient(90deg, #FAFBFD, #F0F3FA)');
  });

  it('рецепты ссылаются на существующие градиенты, тени и цвета; значения PLAN', () => {
    for (const [name, recipe] of Object.entries(recipes)) {
      expect(gradients, name).toHaveProperty([recipe.gradient]);
      if ('shadow' in recipe) expect(shadows, name).toHaveProperty([recipe.shadow]);
      if ('color' in recipe) expect(colors, name).toHaveProperty([recipe.color]);
      if ('border' in recipe) expect(isColor(recipe.border), name).toBe(true);
    }
    expect(recipes.primary.inset).toEqual([
      '0 1px 0 rgba(255, 255, 255, 0.5)',
      '0 -1px 0 rgba(100, 140, 195, 0.25)',
    ]);
    expect(recipes.primary.textShadow).toBe('0 1px 0 rgba(15, 85, 180, 0.2)');
    expect(recipes['button-primary'].shadow).toBe('glow-button-primary');
    // Кайма по сторонам «от света» (замер 9315, 9303).
    expect(recipes['choice-chip'].borderSides).toEqual({
      top: '#FAFBFD',
      right: '#FEFEFF',
      bottom: '#FCFCFD',
      left: '#FAFCFD',
    });
    for (const [name, recipe] of Object.entries(recipes)) {
      if ('borderSides' in recipe) {
        for (const color of Object.values(recipe.borderSides)) {
          expect(isColor(color), name).toBe(true);
        }
      }
    }
    expect(recipes['nav-active'].inset).toEqual([
      '0 1px 0 rgba(255, 255, 255, 0.42)',
      '0 -1px 0 #166FE4',
    ]);
    expect(recipes.badge.inset).toEqual(['0 0 0 1px #C2DDFD', '0 2px 0 rgba(255, 255, 255, 0.43)']);
    expect(recipes['button-primary'].border).toBe('#BBDAFE');
    expect(recipes['button-primary'].inset).toEqual(['0 1px 0 rgba(255, 255, 255, 0.38)']);
    // Бейджи Hot и скидки: ободок + строки 1px сверху и снизу; у белого текста — тень.
    for (const name of ['hot', 'discount-lime', 'discount-red'] as const) {
      expect(recipes[name].inset, name).toEqual([
        '0 1px 0 rgba(255, 255, 255, 0.62)',
        '0 -1px 0 rgba(40, 50, 70, 0.1)',
      ]);
    }
    expect(recipes.hot.border).toBe('#FDD096');
    expect(recipes.hot.textShadow).toBe('0 1px 0 rgba(120, 45, 25, 0.2)');
    expect(recipes['discount-red'].textShadow).toBe(recipes.hot.textShadow);
    expect(recipes['discount-lime']).not.toHaveProperty('textShadow');
    expect(recipes.cta).toMatchObject({
      border: 'rgba(255, 255, 255, 0.7)',
      inset: ['0 1px 0 rgba(255, 255, 255, 0.35)'],
      shadow: 'glow-cta',
    });
    expect(recipes['favorite-btn-active'].inset).toEqual(['0 -1px 0 #FEC7D2']);
    expect(recipes['favorite-btn-active'].ring).toEqual({
      width: 4,
      color: 'rgba(254, 79, 120, 0.14)',
    });
    expect(recipes['discount-lime'].border).toBe('#DFFC92');
    expect(recipes['discount-red'].border).toBe('#FAB5B4');
  });
});

describe('тени §12.2', () => {
  it('значения по PLAN', () => {
    expect(shadows).toMatchObject({
      card: '0 15px 30px rgba(20, 40, 80, 0.08)',
      control: '0 10px 16px rgba(20, 40, 80, 0.07)',
      nav: '0 20px 50px rgba(20, 40, 80, 0.08)',
      photo: '0 18px 36px rgba(20, 40, 80, 0.1)',
      'glow-nav': '0 11px 22px rgba(10, 128, 251, 0.3)',
      // Прежняя `shadow-input` PLAN осталась у неактивного таба [9295].
      'tab-inactive': '0 15px 30px -6px rgba(20, 40, 80, 0.09)',
    });
    // Замеры, расходящиеся с PLAN (JSDoc shadows.ts): 9295, 9314, 9294, 9326; поле поиска —
    // этап 3 (9297, 9328, 9299).
    expect(shadows).toMatchObject({
      input: '0 15px 36px -2px rgba(20, 40, 80, 0.12)',
      'glow-tab': '0 17px 29px rgba(10, 128, 251, 0.3)',
      'glow-button-primary': '0 15px 27px rgba(10, 128, 251, 0.2)',
      'glow-badge': '0 8.5px 16px rgba(10, 128, 251, 0.3)',
      'glow-cta': '0 12px 22px rgba(23, 128, 250, 0.24)',
      'product-card': '0 30px 70px rgba(20, 40, 80, 0.16)',
    });
    expect(bevel).toEqual({
      border: { width: 1, color: 'white' },
      insetLine: { offsetY: -1, color: 'bevel-line' },
    });
    expect(blurs).toEqual({ backdrop: 8 });
  });

  it('цвета в тенях валидны, inset-ободки ссылаются на существующие цвета', () => {
    for (const [name, value] of Object.entries({ ...shadows, ...insetShadows, ...dropShadows })) {
      for (const color of colorsIn(value)) {
        expect(isColor(color), `${name}: ${color}`).toBe(true);
      }
    }
    for (const [name, value] of Object.entries(insetShadows)) {
      for (const [, token] of value.matchAll(/var\(--color-([\w-]+)\)/g)) {
        expect(colors, name).toHaveProperty([token as string]);
      }
    }
  });

  it('маски и длительности', () => {
    expect(masks['carousel-edge'].image).toContain('var(--fade-start, #000)');
    expect(durations).toEqual({ accordion: 250, segment: 120 });
  });
});

describe('типографика §12.3', () => {
  it('системный стек шрифтов', () => {
    expect(fontFamily.sans.join(', ')).toBe(
      '-apple-system, BlinkMacSystemFont, system-ui, Roboto, "Segoe UI", sans-serif',
    );
  });

  it('имена стилей трёх таблиц не пересекаются', () => {
    const names = [
      ...Object.keys(typeStyles),
      ...Object.keys(secondBatchTypeStyles),
      ...Object.keys(thirdBatchTypeStyles),
    ];
    expect(new Set(names).size).toBe(names.length);
    expect(Object.keys(allTypeStyles)).toHaveLength(names.length);
  });

  it('цвета стилей — существующие токены; lh без замера помечен', () => {
    for (const [name, style] of Object.entries(allTypeStyles)) {
      for (const color of style.colors) {
        expect(colors, name).toHaveProperty([color]);
      }
      if ('lineHeightAssumed' in style) {
        expect(style.lineHeight, name).toBe(DEFAULT_LINE_HEIGHT);
      }
    }
  });

  it('первая таблица', () => {
    // Вес — PLAN 800; 900 по замеру 9296 — калибровка рендера стенда (packages/ui/src/styles.css).
    expect(typeStyles.display).toMatchObject({ size: 32, weight: 800, lineHeight: 1.1 });
    expect(typeStyles.display).not.toHaveProperty('letterSpacing');
    expect(typeStyles.input).toMatchObject({ size: 18, weight: 500 });
    expect(typeStyles['contact-value']).toMatchObject({ size: 16, weight: 800 });
    expect(typeStyles.overline).toMatchObject({ size: 13, weight: 800 });
    expect(typeStyles['title-xl']).toMatchObject({ size: 23, weight: 900, lineHeight: '24px' });
    expect(typeStyles['list-lg']).toMatchObject({
      size: 22.5,
      weight: 500,
      lineHeight: '25px',
      accentWeight: 800,
    });
    expect(typeStyles['product-name']).toMatchObject({
      size: 16,
      weight: 700,
      lineHeight: '17px',
      clamp: { lines: 2, ellipsis: true },
    });
    expect(typeStyles['button-2l']).toMatchObject({ size: 14.7, weight: 900, lineHeight: 1 });
    // Замеры 9302, 9294 «эталон уже / светлее» (в PLAN 13/800 +0.05em и 12/900 +0.04em); вес
    // label-caps — PLAN 800 (900 — калибровка стенда).
    expect(typeStyles['label-caps']).toMatchObject({
      size: 12,
      weight: 800,
      lineHeight: 1,
      letterSpacing: '0.15px',
      uppercase: true,
    });
    expect(typeStyles['caption-caps']).toMatchObject({ size: 12, weight: 800, uppercase: true });
    expect(typeStyles['caption-caps']).not.toHaveProperty('letterSpacing');
    expect(typeStyles['micro-caps']).toMatchObject({ size: 11, weight: 900, uppercase: true });
    expect(typeStyles.rate).toMatchObject({ size: 10.5, weight: 800, lineHeight: 1.2 });
    expect(typeStyles.rate.colors).toEqual(['rate-fg']);
    expect(typeStyles['label-caps'].colors).toEqual(['label-chip-fg']);
  });

  it('вторая партия и режим без доступа', () => {
    expect(secondBatchTypeStyles['title-page']).toMatchObject({
      size: 28,
      weight: 900,
      align: 'center',
      letterSpacing: '-0.017em',
    });
    expect(secondBatchTypeStyles['state-title']).toMatchObject({ letterSpacing: '-0.2px' });
    // Кегль по ширине строки (эталон шире) — калибровка стенда, в токене — PLAN.
    expect(secondBatchTypeStyles['page-subtitle']).toMatchObject({ size: 14, weight: 800 });
    expect(secondBatchTypeStyles['filter-sub']).toMatchObject({ size: 13, weight: 800 });
    expect(secondBatchTypeStyles['sheet-subtitle']).toMatchObject({ size: 14.33, weight: 800 });
    expect(secondBatchTypeStyles.cta).toMatchObject({ size: 15.33, weight: 800 });
    expect(secondBatchTypeStyles.status).toMatchObject({ size: 11, weight: 800 });
    expect(secondBatchTypeStyles['price-sm'].colors).toEqual(['text-primary']);
    // Тексты «Настроек» ≈0,96 от PLAN (замер 9305/9327).
    expect(secondBatchTypeStyles['row-value']).toMatchObject({
      size: 13.4,
      weight: 900,
      lineHeight: '16px',
    });
    expect(secondBatchTypeStyles['faq-a']).toMatchObject({
      size: 14,
      weight: 500,
      lineHeight: '19px',
    });
    expect(secondBatchTypeStyles['supplier-name']).toMatchObject({
      size: 17,
      weight: 900,
      lineHeight: '18px',
      clamp: { lines: 2 },
    });
    expect(secondBatchTypeStyles['price-old']).toMatchObject({
      size: 18,
      weight: 600,
      lineThrough: { thickness: 2 },
    });
    expect(secondBatchTypeStyles['subscribe-title']).toMatchObject({
      size: 21,
      weight: 800,
      lineHeight: '23px',
    });
    expect(secondBatchTypeStyles['state-desc']).toMatchObject({
      size: 13.5,
      weight: 700,
      lineHeight: '18px',
    });
    // Стили по замерам этапа 2.2, которых нет в PLAN.
    expect(secondBatchTypeStyles['filter-title']).toMatchObject({ size: 20.33, weight: 900 });
    expect(secondBatchTypeStyles['supplier-page-name']).toMatchObject({ size: 21.33 });
    expect(secondBatchTypeStyles['chip-sm']).toMatchObject({ size: 11, weight: 800 });
  });
});

describe('радиусы и отступы §12.4', () => {
  it('шкала радиусов: имя = значение, замеры сохранены', () => {
    for (const [name, token] of Object.entries(radii)) {
      expect(token.value).toBe(Number(name));
    }
    expect(Object.keys(radii).map(Number)).toEqual([12, 14, 16, 20, 22, 24, 26, 30, 32]);
    expect(radii[12].measured).toBe('11');
    expect(radii[30].measured).toBe('29,4; по краю 9294 — 29,0–29,3');
    expect(radiusPill).toBe('9999px');
    expect(radiusRound).toBe('50%');
  });

  it('точные значения второй партии', () => {
    expect(exactRadii).toMatchObject({
      'faq-card': 20,
      'choice-chip': 19,
      'button-primary': 17,
      cta: 17.5,
      'note-card': 17,
      // Замер 9314/9317 по внешнему краю рамки (в PLAN ≈12).
      'supplier-avatar': 14,
      plaque: 15,
      'hero-collapsed': 23,
    });
  });

  it('шкала отступов и поля страниц', () => {
    expect(spacingUnit).toBe('1px');
    expect(spacingScale).toEqual([4, 6, 8, 10, 12, 14, 16, 18, 20, 24]);
    expect(pageGutters.home).toBe(10);
    expect(pageGutters.catalogSearch).toBe(12);
    expect(pageGutters.gallery).toBe(14);
    expect(pageGutters.heroSearch).toBe(16);
    expect(pageGutters.catalogGrid).toBe(18);
  });
});

describe('ритм экранов §12.5 и методика §12.0', () => {
  it('вьюпорт и скриншоты', () => {
    expect(viewport).toMatchObject({ width: 390, height: 718.67, scale: 3 });
    expect(viewport.screenshot).toEqual({ width: 1170, height: 2532, webviewTop: 376 });
  });

  it('выборка по экранам', () => {
    expect(layout.home.search).toEqual({ top: 65, bottom: 125, width: 358, height: 60 });
    expect(layout.home.tiles).toEqual({ top: 365, rowHeight: 142.33, rowGap: 8, columnGap: 7 });
    // Замер 9301 (в PLAN 73,7–606,3).
    expect(layout.product.gallery).toEqual({ top: 72.67, bottom: 604.67, width: 362, height: 532 });
    // Кнопки шапки — замер 9300/9301/9314 (в PLAN 14,3–58,3), как у шапки поставщиков.
    expect(layout.product.buttons).toEqual({ top: 15.3, bottom: 59.3 });
    expect(layout.productList.buttons).toMatchObject({ top: 15.3, bottom: 59.3 });
    expect(layout.productList.buttons.top).toBe(layout.suppliers.headerButton.y);
    expect(layout.favorites.tabs).toMatchObject({
      width: 180,
      height: 54,
      gap: 10,
      counter: { width: 25, height: 24 },
    });
    expect(layout.bottomNav).toMatchObject({
      width: 372,
      height: 74,
      side: 9,
      bottom: 16,
      activeCircle: 44,
      contentPaddingBottom: 106,
    });
    expect(layout.bottomNav.bottom + layout.bottomNav.height + 16).toBe(
      layout.bottomNav.contentPaddingBottom,
    );
    expect(layout.settings.rows.dividers).toEqual([173, 224, 275, 326]);
    expect(layout.faq.cards.closedHeight).toEqual({ 1: 62, 2: 64, 3: 82 });
    expect(layout.sortSheet.row).toEqual({ height: 57, divider: 1, dividerAfterLast: true });
    expect(layout.homeNoAccess.hotOffersCard.photo).toEqual({
      width: 124,
      height: 151,
      radius: 16,
    });
    expect(layout.homeScrolled.bar).toEqual({ top: 0, bottom: 83.33, radius: 23 });
    expect(layout.settingsNoAccess.plaque).toMatchObject({ width: 320, height: 58, radius: 15 });
  });
});

describe('размеры и иконки §12.6', () => {
  it('компоненты', () => {
    expect(sizes.iconButton).toBe(44);
    // Замеры этапа 2.2 (в PLAN: Ø35 / 9 / 10; 51,3; padding 4, gap 5, 60; heart 22 / 3,5).
    expect(sizes.photoHeart).toEqual({ size: 35.67, top: 9, right: 9 });
    expect(sizes.searchField.height).toBe(52.33);
    expect(sizes.segmentedControl).toMatchObject({ padding: 3, gap: 3, columns: [61, 61] });
    expect(sizes.heroFavButton).toMatchObject({ icon: 32.33, strokeWidth: 3 });
    expect(sizes.radio.size).toBe(22);
    expect(sizes.statusChip).toEqual({ width: 73, height: 29 });
    expect(sizes.backPill).toEqual({ width: 105.33, height: 38 });
  });

  it('PhotoDots sm / xs / lg (замеры 9300, 9318, 9301)', () => {
    expect(photoDots.sm).toMatchObject({
      dot: 6,
      active: { width: 13, height: 6 },
      gap: 6.5,
      pill: { height: 23.33, paddingX: 9 },
      position: { right: 8, bottom: 8 },
    });
    expect(photoDots.xs).toMatchObject({ dot: 5, pill: { width: 68, height: 19.33 } });
    expect(photoDots.lg).toMatchObject({
      dot: 7,
      active: { width: 17, height: 8 },
      gap: 14,
      pill: { width: 126, height: 30 },
      position: { bottom: 10, centered: true },
    });
    expect(photoDots.pillBorder).toBe(1);
  });

  it('иконки Lucide: kebab-case, размеры по таблице', () => {
    expect(iconStroke.width).toBe(2);
    for (const [place, spec] of Object.entries(icons)) {
      expect(spec.size, place).toBeGreaterThan(0);
      for (const name of spec.names) {
        expect(name, place).toMatch(/^[a-z]+(-[a-z0-9]+)*$/);
      }
    }
    expect(icons.nav).toEqual({ names: ['layout-grid', 'house', 'heart', 'user-round'], size: 28 });
    expect(icons.button44).toMatchObject({ size: 24, strokeWidth: 2.33 });
    expect(icons.photoHeart).toMatchObject({ size: 21, strokeWidth: 2.67 });
    expect(icons.favoriteButton).toMatchObject({ size: 21, strokeWidth: 2.67 });
    expect(icons.heroFav).toMatchObject({ size: 32.33, strokeWidth: 3 });
    expect(icons.allProducts).toEqual({ names: ['package'], size: 32 });
    expect(icons.chip).toEqual({ names: ['badge-check'], size: 14 });
    expect(icons.hot).toEqual({ names: ['flame'], size: 12 });
    expect(icons.filters).toEqual({ names: ['sliders-horizontal'], size: 18 });
    // Цвет иконки — токен colors.ts: одно место для компонента и CSS (`text-<токен>`).
    for (const [place, spec] of Object.entries(icons)) {
      if ('color' in spec) expect(colors, place).toHaveProperty([spec.color]);
    }
    expect(icons.iconButton42).toEqual({
      names: ['arrow-left'],
      size: 21,
      color: 'icon-button-42',
    });
    expect(colors['icon-button-42']).toBe('#233044');
    expect(sizes.iconButton42).toBe(42);
  });
});

describe('слои §5.1 и motion §12.7', () => {
  it('z-index', () => {
    expect(zIndex).toEqual({
      overlay: 1,
      gallery: 1,
      sticky: 30,
      nav: 40,
      backdrop: 50,
      sheet: 60,
      toast: 70,
    });
  });

  it('pressed', () => {
    expect(press).toEqual({ scale: 0.97, brightness: 0.96, durationMs: 120 });
  });
});
