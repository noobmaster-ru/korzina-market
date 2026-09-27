# @tema/ui-tokens

Токены дизайн-системы из PLAN §12 (слои — §5.1). Используются в TypeScript и в Tailwind 4.

## Как устроено

- **Источник правды — `src/*.ts`.** Значения — из PLAN §12. Где воспроизводимый замер скриншота разошёлся с PLAN, в коде стоит замер, а в JSDoc — скрины, значение PLAN и пометка `[уточнить]` (порядок — «Как добавить или поменять токен»). Альтернативные замеры из скобок PLAN лежат в `colorAlternatives`. Пометки `≈` и `[уточнить]` стоят в JSDoc.

  | Модуль | Раздел PLAN |
  |---|---|
  | `colors` | §12.1, все таблицы: бренд, поверхности, текст, вторая партия, режим без доступа; цвета из описаний §12.6 (`componentColors`) |
  | `gradients` | градиенты и рецепты §12.1 |
  | `shadows` | §12.2 и размытия |
  | `typography` | §12.3, обе таблицы |
  | `radii`, `spacing` | §12.4 |
  | `layout` | §12.5 и методика §12.0 |
  | `sizes` | §12.6: компоненты, PhotoDots, иконки Lucide |
  | `z-index` | §5.1 |
  | `motion` | §12.7 |
  | `telegram` | цвета хрома Telegram для старта |

- **`src/theme.css` генерируется:** `pnpm --filter @tema/ui-tokens gen` (скрипт `scripts/generate-css.ts`, рендер — `scripts/theme-css.ts`). Файл коммитится. Руками его не правят: тест `test/theme-css.test.ts` падает, если файл разошёлся с генератором. Проверить без записи: `node scripts/generate-css.ts --check`.
- **Подключение** — в CSS приложения через вход пакета ui: он импортирует `theme.css` и добавляет `@source` на компоненты (пути в `@source` считаются от файла, где директива стоит):
  ```css
  @import "tailwindcss";
  @import "@tema/ui/tailwind.css";
  ```
  Стенд packages/ui (`src/styles.css`) подключает `@tema/ui-tokens/theme.css` напрямую и сканирует `src` вместе с историями.
  В `theme.css` три части:
  - `@theme static` — все переменные попадают в `:root`, даже неиспользуемые;
  - `@utility` — рецепты;
  - `@layer base` — `-webkit-font-smoothing: antialiased`.
- **Палитры Tailwind сброшены.** Это `--color-*`, `--shadow-*`, `--inset-shadow-*`, `--drop-shadow-*`, `--text-shadow-*`, `--radius-*`, `--text-*`, `--font-*`, `--leading-*`, `--tracking-*`, `--ease-*`, `--animate-*`, `--blur-*`. Классы вроде `text-red-500` или `shadow-lg` не генерируются. Веса `font-bold` / `font-black` остались.
- **`--spacing: 1px`.** Число в утилите — это CSS px из замера: `w-358 h-60 px-16 gap-8 top-65 leading-24`. Дробные значения пишутся произвольными: `h-[51.33px]`.
- **Модули без побочных эффектов** (`sideEffects` — только `*.css`). Бандл приложения получает только импортированные токены.
- **Biome** разбирает Tailwind-синтаксис `theme.css` через вложенный `biome.json` с `css.parser.tailwindDirectives`.

## Токен PLAN → CSS-переменная → утилита

| PLAN | Переменная | Утилита | Пример |
|---|---|---|---|
| цвет `accent`, `text-strong`, `bevel-line`… (§12.1), цвет из §12.6 (`icon-button-42`) | `--color-<токен>` | `bg-*`, `text-*`, `border-*`, `fill-*`, `stroke-*`, `ring-*` | `bg-accent`, `text-text-strong`, `border-divider`, `bg-backdrop`, `text-icon-button-42` |
| «белый», `on-accent` (§12.3) | `--color-white`, `--color-on-accent` | как у цветов | `text-white` |
| градиент `gradient-<имя>` / `nav-bg` / `note-bg` / `hot-card-bg` / `avatar-placeholder` / `favorite-btn-active` | `--gradient-<имя>` (без `gradient-` и `-bg`) | `bg-<имя>`: только фон, все слои. Имена градиентов не совпадают с цветами (проверяет тест), поэтому `bg-page` — градиент, а `bg-accent` — цвет | `bg-page`, `bg-nav`, `bg-note`, `bg-hot-card` |
| шиммер скелетона `#DCE1E8→#E6EAF0` | `--gradient-shimmer`, `--animate-shimmer` | `skeleton` (при reduced motion статичный), `animate-shimmer` | `skeleton rounded-16` |
| рецепт §12.1: блик, ободок, кольцо, свечение | — | `recipe-<имя>` (список ниже) | `recipe-cta h-44 rounded-16 type-cta` |
| тень `shadow-card`…, `glow-tab`… (§12.2) | `--shadow-<имя>` | `shadow-<имя>` | `shadow-card`, `shadow-glow-nav` |
| `bevel` (§12.2) | `--inset-shadow-bevel` | `bevel` (рамка 1px белая + inset-линия) или `inset-shadow-bevel` | `bevel shadow-card` |
| blur подложки и ♡ в карусели | `--blur-backdrop`, `--blur-fav-glass` | `backdrop-blur-backdrop`, `backdrop-blur-fav-glass` | `bg-backdrop backdrop-blur-backdrop` |
| `r-12…r-32`, `pill`, `round` (§12.4) | `--radius-12…32`, `--radius-pill`, `--radius-round` | `rounded-12…32`, `rounded-pill`, `rounded-round` | `rounded-22` |
| точные радиусы второй партии и §12.5 | `--radius-faq-card`, `-choice-chip`, `-button-primary`, `-note-card`, `-supplier-avatar`, `-plaque`, `-hero-collapsed` | `rounded-<имя>` | `rounded-choice-chip` |
| стиль текста `display`, `title-xl`… (§12.3, обе таблицы) | — | `type-<стиль>`: размер, вес, lh, трекинг, регистр, зачёркивание. Цвет задаётся отдельно | `type-title-xl text-text-strong` |
| `micro` 11/900 UPPER (сегмент) | — | `type-micro-caps`; `type-micro` — вариант 11/800 для чипов | `type-micro-caps text-accent-text` |
| отступ до cap (§12.3) | — | `trim-cap` (`text-box: trim-both cap alphabetic`) | `type-display trim-cap` |
| z-index §5.1 | `--z-overlay`, `-gallery`, `-sticky`, `-nav`, `-backdrop`, `-sheet`, `-toast` | `z-<слой>` | `z-nav` |
| pressed (§12.7) | `--transition-duration-press`, `--ease-standard` | `pressable` (`scale .97` + `brightness .96`, 120 мс; при reduced motion без scale), `duration-press`, `ease-standard` | `pressable` |
| шрифт (§12.3) | `--font-sans` | по умолчанию на `html`, `font-sans` | — |

**Рецепты.** Фон, рамка, inset-ободки, кольцо, свечение, цвет и тень текста задаются одним классом. Тени идут через слоты Tailwind:
- `shadow-none` или `ring-0` снимают свою часть рецепта;
- `bevel` и `inset-shadow-*` перетирают inset-ободки рецепта.

| Утилита | Состав |
|---|---|
| `recipe-primary` | `gradient-primary` с бликом (пятно + полоса), ободки inset: сверху белый α 0,5, снизу `#3C93EC`; `glow-tab`, текст `on-accent` (активный таб) |
| `recipe-nav-active` | `gradient-nav-active`, ободки inset: сверху белый α 0,42, снизу `#166FE4`; `glow-nav` (активный круг нав-бара) |
| `recipe-badge` | `gradient-badge`, кольцо inset 1px `#C2DDFD` и под ним строка белого α 0,43; `glow-badge`, цифра белая |
| `recipe-hot` | `gradient-hot` с пятном, ободок 1px `#FDD096`, строки 1px под ободком (белый α 0,62 сверху, тёмный α 0,1 снизу), текст белый с тенью 1px |
| `recipe-button-primary` | `gradient-button-primary`, рамка 1px `#BBDAFE`, строка 1px белого α 0,38 под рамкой, `glow-tab`, текст белый («Фильтры») |
| `recipe-cta` | `gradient-cta`, рамка 1px `rgba(255,255,255,.7)`, inset `0 1px 0 rgba(255,255,255,.35)`, `glow-cta`, текст белый |
| `recipe-discount-lime` / `recipe-discount-red` | градиент с пятном, рамка `#DFFC92` / `#FAB5B4`, строки 1px как у Hot, текст `discount-*-fg` (у красного — с тенью 1px) |
| `recipe-favorite-btn-active` | `favorite-btn-active`, рамка 1px белая, кольцо 4px `rgba(254,79,120,.14)`, `glow-favorite`, иконка `favorite` |
| `recipe-choice-chip` | `gradient-choice-chip`, рамка ≈`#FDFEFE`, текст `choice-chip-fg` |
| `recipe-hot-badge-lg` | `gradient-hot-badge-lg`, иконка белая |

Числа из §12.5 и §12.6 (ритм экранов, размеры компонентов, иконки) живут только в TS: `layout`, `sizes`, `photoDots`, `icons`. В разметке пишем те же числа утилитами.

## Как добавить или поменять токен

1. Значение берём из PLAN §12. Если PLAN его не даёт или воспроизводимый замер скриншота (§12.0, `pnpm --filter @tema/ui measure`) с ним расходится, в код идёт замер: в JSDoc — номера скринов, замер, значение PLAN и `[уточнить]`, в отчёт — пункт «PLAN §12 требует правки». PLAN правит пользователь. То же правило — в packages/ui/README.md.
2. Правим нужный модуль в `src/`. Имя токена — как в PLAN. `≈` и `[уточнить]` пишем в JSDoc.
3. `pnpm --filter @tema/ui-tokens gen` — обновится `src/theme.css`.
4. Если это новая категория, добавляем её в `scripts/theme-css.ts` и в таблицу выше.
5. `pnpm --filter @tema/ui-tokens typecheck && pnpm --filter @tema/ui-tokens test`.

## Что ждёт уточнения

Значения по умолчанию уже стоят и помечены `[уточнить]` в коде.

**Замеры, которых нет в PLAN:**
- `dots-pill-bg` (затемнение 7%, 9318) и `dots-pill-border` (≈35% белого);
- `glow-favorite` — оценка по 9322;
- `blur-fav-glass` — 8px, как у подложки;
- строки 1px под ободком и тень текста у бейджей Hot и скидки (`recipe-hot`, `recipe-discount-*`);
- цвет `icon-button-42` (`#233044`) — из текста §12.6, в таблицах §12.1 его нет.

**Замеры, которые расходятся с PLAN** (скрины и rmse — в JSDoc `gradients.ts`, `colors.ts`, `layout.ts`, `sizes.ts`):
- углы и стопы `nav-active`, `badge`, `tab-inactive`, `notice`, `button-primary`, `cta` (≈145deg), `filter-card` (165deg), `hot` и `discount-*` (135deg), `hot-badge-lg`;
- блики `primary`, `hot`, `discount-*`; ободки `primary`, `nav-active`, `badge`, `button-primary`, `hot`, `discount-red`;
- `segment-track`, `divider-settings` (полупрозрачный);
- кнопки шапки «Списка» и «Товара» — 15,3–59,3 (в PLAN 14,3–58,3);
- штрих иконок в кругах 44 — 2,33, стрелка IconButton 42 — 21.

**Стили текста:**
- lh 1.2 у стилей без lh в PLAN (`lineHeightAssumed`);
- вес `caption-label` — замер дал 700–800.

**Порог бейджа скидки:** 50% (`discountRedThreshold`).

**Motion:**
- кривая — `ease`;
- длительность шиммера — 1500 мс.
