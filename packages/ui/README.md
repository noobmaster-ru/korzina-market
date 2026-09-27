# @tema/ui

Компоненты дизайн-системы (PLAN §12.7), стенд Storybook и визуальная сверка с эталонами скриншотов (§18 п.3, этап 2). Токены лежат в `@tema/ui-tokens`, их README описывает, какие утилиты есть. Образец компонента — `src/controls/IconButton.tsx`, его истории и `test/IconButton.test.tsx`.

## Структура

```
src/
  index.ts            публичный экспорт: компонент + его типы
  tailwind.css        CSS-вход для приложения: токены + @source на компоненты, без историй
  styles.css          стили стенда: весь src вместе с историями
  lib/cx.ts           склейка классов
  navigation/         AppHeader, ScreenHeader A/B/C, BottomNav, BackPill
  controls/           IconButton, FavoriteButton, Primary/SecondaryButton, ChipButton,
                      SearchField, SegmentedTabs, SegmentedControl, RadioRow
  cards/              InfoCard, SubscribeCard, CategoryTile, Subcategory*, ProductCard*,
                      ProductGallery, PhotoDots, PriceCard, Section/Supplier*/Profile/
                      Currency/Subscription/Note/Filter/HotOffers-карточки, Settings*, Accordion
  sheets/             BottomSheet, ContactRow, SortSheet, CategoryPickerSheet
  misc/               Badge/Counter, Chip, StatusChip, HotBadge, DiscountBadge, OldPrice,
                      ImportantPill, EmptyState, Skeleton, InfoPlaque, StateTitle/Desc
test/                 юнит-тесты компонентов (happy-dom + Testing Library)
.storybook/           main.ts — Vite + Tailwind; preview.tsx — кадр 390×718,67 и параметр visual
visual/
  refs.manifest.ts    эталоны: маски, compareOnly, scrollY (всё с замерами в reason)
  fixtures.manifest.ts фото, аватары и плитки, вырезанные из эталонов
  lib/                сравнение: pixelmatch + метрика границ; ICC P3 → sRGB
  harness/            захват истории в Chrome и вердикт
  specs/              Playwright
  refs/ fixtures/ .output/   генерируются, лежат в .gitignore
scripts/              refs, fixtures, measure, visual-compare
```

Один компонент — один файл `Имя.tsx` и истории `Имя.stories.tsx` рядом. Подкомпоненты, которые снаружи не используются, живут в том же файле.

## Конвенции компонентов

- **React 19, function components**, именованный экспорт. `forwardRef` не нужен: `ref` приходит пропом, он уже есть в `ComponentProps<'button'>`.
- **Пропсы:** `interface XProps extends Omit<ComponentProps<'el'>, …>`. Всё остальное (`...props`) и `className` пробрасываются на корень. `className` нужен для внешних отступов и позиционирования, собственные утилиты компонента им не переопределяют: `cx` только склеивает строки, tailwind-merge нет.
- **Классы — только утилиты токенов:**
  - `bg-accent`, `text-text-strong`, `type-title-xl`, `trim-cap`, `rounded-22`;
  - `shadow-card`, `bevel`, `recipe-*`, градиенты `bg-<имя>` (`bg-page`, `bg-notice`), `z-*`, `pressable`, `skeleton`;
  - числа из замеров через `--spacing: 1px`: `size-44 px-16 gap-8`, дробные — `h-[51.33px]`.

  Если размера нет в токенах, пиши произвольное `[…]` и рядом комментарий-источник: «замер 9301» или «§12.6». Для цвета заводим токен: цвет из описания компонента §12.6 — в `componentColors` (`text-icon-button-42` у IconButton 42), замер вне PLAN — в своей группе с `[уточнить]`. Hex в классе — только временно, с тем же комментарием.
- **Иконки** — компоненты Lucide с `aria-hidden`. Размер и штрих берутся из токенов: `size={icons.<место>.size}`, `strokeWidth={spec.strokeWidth ?? iconStroke.width}`. Прочие размеры — `sizes`, `photoDots`.
- **Варианты** — объект `VARIANTS … as const satisfies Record<…>`. Вариант дублируется атрибутом на корне (`data-size="44"`).
- **Состояния:** нативные атрибуты и aria (`disabled`, `aria-pressed`, `aria-expanded`, `aria-selected`). Для того, чего нет в HTML, — `data-state="open|closed|on|off"`. Стили состояний пишутся вариантами: `disabled:`, `aria-pressed:`, `data-[state=open]:`.
- **Состояния §12.7:**
  - pressed — утилита `pressable` на всём, что нажимается;
  - disabled — нативный `disabled`;
  - loading — `skeleton` на том же боксе или компонент Skeleton.

  Если состояния нет на скриншоте, делай минимальное решение на тех же токенах и ставь `[уточнить]` в комментарии.
- **Фич не выдумываем.** Делаем только то, что есть на скриншоте, в PLAN или требуется платформой. Если скриншота нет совсем, пишем `[ждём скрин]` и не делаем (так у IconButton нет размера 36). Тексты передаются пропсами: TEXTS.md подключает приложение. Вместо бренда — `{BRAND}` и заглушки.
- **Замер расходится с PLAN.** Верим воспроизводимому замеру. В комментарий пишем номера скринов, оба значения и `[уточнить]`, в отчёт — пункт «PLAN §12 требует правки» (PLAN правит пользователь). Правило общее с packages/ui-tokens/README.md. Примеры у IconButton: штрих 2,33, иконка 42 → 21, цвет иконки `text-primary`.
- **Экспорт** — в `src/index.ts`. **Тест** — `test/Имя.test.tsx`: роль и доступное имя, состояния, проброс `ref` и `className`, `afterEach(cleanup)` (глобалов у Vitest нет).

## Истории и параметр `visual`

```tsx
export const Back9301: Story = {
  name: 'Назад (9301)',
  tags: ['visual'],                         // только у историй с ref
  parameters: {
    visual: {
      ref: '9301',                          // эталон visual/refs/9301.png
      place: { x: 10, y: 15.33 },           // где корень истории стоит на скриншоте
      region: { x: 4, y: 9.33, width: 56, height: 56.67 }, // что сравнивать
    } satisfies VisualParams,
  },
};
```

- История рисуется в кадре 390 × 718,67 CSS px. Это webview на эталоне, (0, 0) — его верх. Координаты кратны 1/3 CSS px: 15.33, 56.67.
- **`place`** ставит корень истории абсолютно в точку скриншота. Обёртка — flex-колонка, поэтому inline-компонент не уезжает на базовую линию. `width`/`height` задавай, если компонент тянется по родителю (карточка 358 → `width: 358`). У экранных композиций (этап 3) `place` нет, история занимает весь кадр.
- **`region`** — компонент с запасом 3–6 px. Вплотную нельзя: край, попавший на границу области, остаётся без пары. Без `region` сравнивается весь кадр.
- **`masks`** — `[{ x, y, width, height, reason }]`. Маска нужна только там, где различие объяснимо: бренд, ассет заказчика, фото без фикстуры, соседний элемент, которого нет в истории. Маски манифеста (индикатор Home, бренд, клавиатура) добавляются сами. Маска «чтобы прошло» не допускается.
- **`scrollY`** — прокрутка скролл-контейнера кадра. Для прокрученных эталонов значение лежит в `refs.manifest.ts`. `tolCss` и `minWithinTol` без причины не меняй.
- **`parameters.frame.background`:** `page` (по умолчанию, `gradient-page`), `white`, `transparent` или любое CSS-значение: `var(--color-brand-blue)`.
- **Тег `visual`** ставь только историям с `ref`. `test:visual` и `visual:compare -- --all` берут всё с тегом. Состояния без скриншота (Disabled, Pressed) идут без тега. Pressed в статике — `className="scale-97 brightness-96"`, это те же значения, что у `:active` в `pressable`.
- **Фикстуры** раздаются стендом из `/fixtures/<файл>`: `<img src="/fixtures/product-grid-1.webp">`. Новая фикстура — запись в `visual/fixtures.manifest.ts` (рамка по замеру, `format: 'webp'` для фото), затем `pnpm --filter @tema/ui fixtures`.
- Шторки Base UI рендерятся порталом в `body` и позиционируются от вьюпорта 719, а не от кадра 718,67. Разница — 1 device px.

## Замеры

`pnpm --filter @tema/ui measure -- <refId | файл.png> <команда>`. Координаты — CSS px от верха webview.

| Команда | Для чего |
|---|---|
| `color <x> <y> [r]` | цвет в точке, `r` — усреднение; сверка с токеном §12.1 (±1 уровень) |
| `row <y> <x0> <x1>` / `col <x> <y0> <y1>` | переходы цвета вдоль линии: края, толщины рамок и штрихов, отступы. `--tol 0` — каждый device px |
| `bbox <x> <y> <w> <h>` | рамка содержимого: иконка, текст, cap-height, центр |
| `match <hex> <x> <y> <w> <h>` | где лежит цвет (иконка `#202A36`, лого) |
| `gradient <x0> <y0> <x1> <y1> [n]` | цвета вдоль отрезка — стопы градиента |
| `crop <x> <y> <w> <h> <out.png> --scale 3` | увеличенная вырезка, чтобы посмотреть через Read |

- Вместо refId можно передать свой кадр (`visual/.output/<storyId>/frame.png`) и мерить его теми же командами.
- Цвет сверяй на 2–3 скриншотах. Соседние тени меняют пиксели: на 9301 тень галереи лежит поверх низа кнопок, на 9300 её нет.
- Белый край на почти белом фоне (перепад ≈7 уровней) метрика видит плохо. Геометрию такого края мерь через `col`/`row` с `--tol 0`.

## Сверка

- `pnpm --filter @tema/ui visual:compare -- <storyId…>` (или `--all`, `--list`) снимает историю в Chrome @3x и сравнивает с эталоном. Если стенд `pnpm --filter @tema/ui storybook` запущен на 6006, он переиспользуется, иначе поднимается свой. Код выхода 1 — критерий не выполнен.
- Результаты лежат в `visual/.output/<storyId>/`:
  - `review.png` — эталон, кадр, оверлей и границы на одном листе;
  - `*.edges.png` — белые точки совпали, красные есть только на эталоне, голубые — только в кадре, серые попали в пояс у масок и в метрику не идут;
  - `*.overlay.png` (50/50), `*.diff.png` (pixelmatch), `frame.png` (кадр целиком), `result.json` (метрики).
- Мелочь лучше видна на увеличенной вырезке: `measure <frame.png> crop … --scale 3`, рядом такая же из эталона.
- `pnpm --filter @tema/ui test:visual` делает то же в Playwright для всех историй с тегом. Отчёт — `visual/.output/playwright-report`.
- **Метрика границ.**
  - Карта границ: Собель по яркости с подавлением немаксимумов, порог 30.
  - Для каждой граничной точки эталона считается расстояние до ближайшей границы кадра того же направления и той же полярности (±1 сектор по 22,5°, точное EDT), и наоборот. Без этого на фото случайная граница почти всегда находилась ближе 2 px: сдвиг карточки 9300 на 3 CSS px проходил. Теперь сдвиг на 1 и 2 CSS px меряется как 1,00 и 2,00, а 2,33 и больше — провал, и на фото, и на плоском UI.
  - Точки в пределах `tolCss` от масок не учитываются в обе стороны: край вдоль маски при сдвиге на 1 device px теряет пару.
  - Область, целиком ушедшая под маски (или вне compareOnly эталона), — провал: сравнивать нечего, и прошёл бы любой кадр.
- **Цвет** в вердикт не входит, его читают в отчёте: `color` в `result.json` и в заголовке `review.png` — наибольшее |Δ| по каналам (mean, p95, p99, max) вне масок и дальше 1 CSS px от границ. Ориентир §12.0 — ±1 уровень; фото из webp-фикстур и сглаживание Chrome дают больше, поэтому смотрим на заливки.
- **Пиксельный diff** (`*.diff.png`, `diffRatio`) — справочный, порог pixelmatch 0,03 (≈ 8 уровней). При пороге 0,1 он не видел перекраску заливки на 20 уровней.
- **Захват:**
  - установленный Chrome (`channel: 'chrome'`), 390×719 @3x, кадр обрезается до 1170×2156;
  - `--force-device-scale-factor=3` — без него Chrome округляет боксы до целых CSS px;
  - FractionalScrollOffsets — дробная прокрутка;
  - `reducedMotion: 'reduce'`.

## Готовность компонента

1. Истории есть на все состояния §12.7: со скриншотов и выведенные — pressed, disabled, loading там, где они применимы.
2. У каждого места, где компонент виден на скриншоте, есть история с `ref`, и `visual:compare` даёт **OK**: `p95 ≤ 2 CSS px` и `в допуске ≥ 95 %` в обе стороны. Ориентир — IconButton: p95 0,33, в допуске ≥ 99,6 %.
3. У масок есть `reason`, и каждая объяснима. `review.png` и `edges` просмотрены, остаточные расхождения описаны в комментарии истории.
4. Отклонения от PLAN записаны: скрин, значение по PLAN, замер.
5. Зелёные `pnpm --filter @tema/ui test`, `typecheck` и `pnpm exec biome check packages/ui`.
