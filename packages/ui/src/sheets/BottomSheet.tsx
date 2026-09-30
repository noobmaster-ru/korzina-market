// BottomSheet (PLAN §5.1, §12.1, §12.5, §12.7): нижняя шторка поверх всего экрана — контакты
// поставщика [9303], сортировка [9320], категории [9315], шторки отмены подписки [9441, 9443];
// на ней же PaywallSheet (§12.7).
// Base UI Drawer: модальная, закрывается свайпом вниз, тапом по подложке и Escape. Портал —
// в body, шторка и подложка позиционируются от вьюпорта (`fixed`) и перекрывают BottomNav
// (`z-backdrop` 50 и `z-sheet` 60 выше `z-nav` 40, §5.1).
//
// Шапка шторки общая: ручка, заголовок, подзаголовок. Содержимое и его нижний отступ задаёт
// шторка-потребитель (SortSheet, SupplierContactsSheet, CategoryPickerSheet): низ у всех разный,
// см. их комментарии.
import { Drawer } from '@base-ui/react/drawer';
import { type ComponentProps, type ReactNode, useRef } from 'react';
import { cx } from '../lib/cx.ts';
import { useMergedRef } from '../lib/use-merged-ref.ts';

/**
 * Подзаголовок шторки: body — имя поставщика в «Контактах» [9303] (`body` 16/500, `text-subtle`);
 * hint — подсказка «Можно выбрать несколько» в «Категориях» [9315] (`sheet-subtitle`).
 */
export type BottomSheetSubtitleVariant = 'body' | 'hint';

/**
 * Заголовок: default — `title-xl` [9303, 9315, 9320]; confirm — крупный `confirm-title` шторок
 * отмены подписки [9441, 9443], обрезан до cap и базовой линии: отступы до соседей — по замеру.
 */
export type BottomSheetTitleVariant = 'default' | 'confirm';

/**
 * Атрибуты `div` (aria-*, data-*, style), `className` и `ref` уходят на попап шторки
 * (`Drawer.Popup`, role="dialog"). `className` — для внешнего позиционирования: собственные
 * утилиты шторки (фон, рамку, радиус) им не перекрывают.
 */
export interface BottomSheetProps extends Omit<ComponentProps<'div'>, 'title' | 'children'> {
  /** Открыта ли шторка (управляемый режим). */
  open?: boolean;
  /** Открыта при монтировании (неуправляемый режим). */
  defaultOpen?: boolean;
  /** Открытие и закрытие: свайп вниз, тап по подложке, Escape. */
  onOpenChange?: (open: boolean) => void;
  /** Вызывается, когда анимация открытия или закрытия закончилась. */
  onOpenChangeComplete?: (open: boolean) => void;
  /** Заголовок (TEXTS.md): «Контакты поставщика», «Какие товары показать сначала», «Категории». */
  title: ReactNode;
  /** Подзаголовок: имя поставщика или подсказка. */
  subtitle?: ReactNode;
  subtitleVariant?: BottomSheetSubtitleVariant;
  titleVariant?: BottomSheetTitleVariant;
  /** Шапка и содержимое по центру [9443]; по умолчанию — от левого края. */
  align?: 'start' | 'center';
  /** Знак над заголовком — круг с галочкой [9443]; по центру. */
  leading?: ReactNode;
  /**
   * Кнопка справа от заголовка — «Сбросить» в «Категориях» [9445]: верх — на 0,67 ниже верха
   * строки заголовка, правый край — по полю содержимого; высота строки от неё не растёт.
   */
  action?: ReactNode;
  /** Содержимое под шапкой; поля по бокам 19 уже заданы, нижний отступ — у содержимого. */
  children?: ReactNode;
  /** Контейнер портала; по умолчанию body. */
  container?: HTMLElement | null;
}

const SUBTITLES = {
  // «Женская и мужская одежда» [9303]: cap 528,67–540 (11,33 — это 16 px), глифы с x 19,33, цвет
  // #8A949B — `text-subtle` точно; `body` 16/500/1.19 (§12.3: «подзаголовок шторки (subtle)»).
  // От низа строки заголовка до строки подзаголовка — 13,33: cap подзаголовка 528,67 при базовой
  // линии заголовка 508 (§12.5: cap 491,7 и 528,7).
  // `type-sheet-subtitle-body` — 16/500 (`body`, cap 11,33), lh как у `body` (19,04). Ширина
  // 220,67 против 216,33 у 16 px в Chrome — кегль 16,33 только на стенде (компенсация рендера, src/styles.css).
  body: 'mt-[13.33px] type-sheet-subtitle-body text-text-subtle',
  // «Можно выбрать несколько» [9315]: глифы 19,67–225 (205,33), cap 289,67–299,67 (≈10), штрих
  // 3 — `type-sheet-subtitle` 14,33/800/18 (кегль по cap, в §12.3 15/800 — JSDoc токена;
  // вес 900 только на стенде (компенсация рендера, src/styles.css)), [уточнить]. Цвет
  // #8793A0 — `sheet-subtitle` точно.
  // Cap — на 40,33 ниже cap заголовка (249,67 → 290; у body — 37): при lh 18 строка
  // подзаголовка — на 16,67 ниже строки заголовка.
  hint: 'mt-[16.67px] type-sheet-subtitle text-sheet-subtitle',
} as const satisfies Record<BottomSheetSubtitleVariant, string>;

/** Прокрутка содержимого, если оно выше предела шторки; без отскока за край (§5.1). */
const SCROLL_AREA = 'overflow-y-auto overscroll-contain';

export function BottomSheet({
  open,
  defaultOpen,
  onOpenChange,
  onOpenChangeComplete,
  title,
  subtitle,
  subtitleVariant = 'body',
  titleVariant = 'default',
  align = 'start',
  leading,
  action,
  children,
  className,
  container,
  ref,
  ...props
}: BottomSheetProps) {
  const confirm = titleVariant === 'confirm';
  // Свой ref нужен для фокуса при открытии; ref снаружи получает тот же узел.
  const popupRef = useRef<HTMLDivElement>(null);
  const setPopupRef = useMergedRef(popupRef, ref);
  return (
    <Drawer.Root
      open={open}
      defaultOpen={defaultOpen}
      onOpenChange={onOpenChange ? (next) => onOpenChange(next) : undefined}
      onOpenChangeComplete={onOpenChangeComplete}
      swipeDirection="down"
    >
      <Drawer.Portal container={container ?? undefined}>
        {/* Подложка `backdrop` rgba(15,23,42,.45) + blur 8 (§12.1) [9303, 9320]; она лежит и под
            шторкой. На 9315 другие слои: подложка без blur, под шторку не заходит (список под
            шторкой не затемнён) и нав-бар поверх шторки — берём единое поведение 9303/9320
            (§5.1 [уточнить], PLAN §19 п.39). Fade: прозрачность падает вместе со свайпом
            (`--drawer-swipe-progress` Base UI). */}
        <Drawer.Backdrop
          className={cx(
            'fixed inset-0 z-backdrop bg-backdrop backdrop-blur-backdrop',
            'opacity-[calc(1-var(--drawer-swipe-progress,0))]',
            'transition-opacity duration-300 ease-standard data-swiping:duration-0',
            'data-starting-style:opacity-0 data-ending-style:opacity-0',
            'motion-reduce:transition-none',
          )}
        />
        <Drawer.Viewport className="fixed inset-0 z-sheet flex items-end justify-center">
          <Drawer.Popup
            {...props}
            ref={setPopupRef}
            // Фокус при открытии — на саму шторку: скринридер читает заголовок, а первая строка
            // списка не получает фокусную рамку до того, как пользователь что-то выбрал.
            initialFocus={popupRef}
            data-subtitle={subtitle === undefined ? undefined : subtitleVariant}
            className={cx(
              // Шторка во всю ширину вьюпорта (9303, 9320: рамка 0–390), верх r-32 (профиль угла
              // 9303 ложится на радиус 32 точно, §12.4).
              'relative flex w-full flex-col rounded-t-32 outline-none',
              // Высота — по содержимому (9303 — 274,33, 9320 — 345,33); длинное содержимое
              // прокручивается внутри вместе с шапкой [9445: ручка ушла за верх]. Предел — 72 %
              // высоты вьюпорта: верх шторки «Категории» [9315] — 201,33 при вьюпорте 718,67
              // (517,33 = 0,72 · 718,67) — [уточнить].
              'max-h-[72dvh]',
              SCROLL_AREA,
              // Фон полупрозрачный: сквозь шторку просвечивает экран под ней. На 9315 под шторкой
              // незатемнённый список поставщиков, и он читается: текст #202A36 на белом даёт на
              // шторке перепад 6–8 уровней (#F8F8F9 → #F1F1F3…#F0F1F2 у «К Б 2А-34 Женская», тот
              // же список, что на 9314, строка в строку), то есть пропускание ≈3 %. На
              // 9320 сквозь шторку видны розовые пятна размытого экрана «Акций» (±2 уровня), на
              // 9303 размытый экран товара ровный. Одна полупрозрачная заливка сходится на всех
              // трёх: над затемнённой подложкой (≈#8B909C в стенде, #70767F–#727A85 на эталонах)
              // она даёт `gradient-sheet` §12.1 (9303 — #F4F4F5 → #E6E9ED, 9320 — #F5F5F6,
              // #EFF1F3 к 495, #E4E7EB у низа), над белым списком 9315 — #F8F8F9 под верхом,
              // #F1F3F5 к 420 и #ECEEF3 к 610 (±2). Токен `gradient-sheet` — стопы PLAN,
              // пересчитанные на α 0,97…0,95 (JSDoc градиента), [уточнить] PLAN §12.1.
              // Рамка 1 px по верху и бокам (`sheet-border`) и светлая строка 1 px под ней
              // (`inset-shadow-sheet`) — непрозрачные: на всех трёх эталонах одинаковые, хотя
              // заливка под ними разная. Ни рамки, ни блика в §12.1 нет — [уточнить].
              // Шторки отмены [9441, 9443] светлее и непрозрачные — `sheet-confirm`.
              confirm ? 'bg-sheet-confirm' : 'bg-sheet',
              'bg-origin-border border border-b-0 border-sheet-border',
              'inset-shadow-sheet',
              // Slide-up: сдвиг вслед за пальцем (`--drawer-swipe-movement-y`), вход и выход — со
              // всей высоты. При reduced motion — без анимации (§12.7).
              'translate-y-(--drawer-swipe-movement-y) transition-transform duration-300 ease-standard',
              'data-swiping:duration-0 data-starting-style:translate-y-full data-ending-style:translate-y-full',
              'motion-reduce:transition-none',
              className,
            )}
          >
            {/* Ручка 42×5 `sheet-handle` (§12.1, §12.5): 9303 — 174,67–216 × 463–468, 9320 — на +19
                от верха шторки, 9315 — +19,33; внутри рамки 1 px — 18. Цвет #A7B2BE точно. */}
            <div
              aria-hidden
              className="mx-auto mt-18 h-5 w-42 shrink-0 rounded-pill bg-sheet-handle"
            />
            {/* Поля 19 от края шторки (строки 19–371, 9303/9320): 18 внутри рамки 1 px. */}
            <Drawer.Content
              className={cx('flex flex-col px-18', align === 'center' && 'text-center')}
            >
              {/* Знак над заголовком [9443]: круг с 397,33 — через 20 после низа ручки (377,33). */}
              {leading !== undefined && <div className="mt-20 flex justify-center">{leading}</div>}
              {/* Заголовок, `text-primary`, шаг строк 24, переносится (§12.3) [9320: 2 строки]. Cap — на
                  29 ниже верха ручки на всех трёх шторках (9303: 463 → 492, 9320: 392,33 → 421,33,
                  9315: 220,67 → 249,67), то есть строка — на 19,33 ниже ручки. Глифы с x 19,33–20:
                  поле 19, как у строк. `title-xl` 23/900 (§12.3): cap 16 как у 23 px, но строки шире —
                  «Контакты поставщика» 270 (в Chrome — 262,67), «Какие товары показать» 284 (276,67),
                  то есть +0,37 на знак — трекинг только на стенде (компенсация рендера,
                  src/styles.css).
                  Шторки отмены [9441, 9443] — `confirm-title`, `text-strong`, по cap: cap на 25,33 ниже
                  низа ручки (9441: 329,33 → 354,67), под знаком — на 21,33 ниже круга (9443: 459,33 →
                  480,67). */}
              {action === undefined ? (
                <Drawer.Title
                  className={cx(
                    confirm
                      ? cx(
                          'type-confirm-title text-text-strong trim-cap',
                          leading === undefined ? 'mt-[25.33px]' : 'mt-[21.33px]',
                        )
                      : 'mt-[19.33px] type-title-xl text-text-primary',
                  )}
                >
                  {title}
                </Drawer.Title>
              ) : (
                // С кнопкой [9445]: строка заголовка 204,67–228,67 (cap 209,33 — содержимое
                // прокручено на 40,33), кнопка «Сбросить» — с 205,33, правый край — по полю
                // содержимого (371). Кнопка выше строки (36 против 24) и свисает под неё: высота
                // обёртки — до низа строки, подзаголовок и чипы стоят там же, где без кнопки
                // (cap 249 и 279,33 — на 40,33 выше, чем на 9315).
                <div className="mt-[19.33px] flex min-w-0 items-start gap-12">
                  <Drawer.Title className="min-w-0 flex-1 type-title-xl text-text-primary">
                    {title}
                  </Drawer.Title>
                  <div className="mt-[0.67px] h-[23.33px] shrink-0">{action}</div>
                </div>
              )}
              {subtitle !== undefined && (
                <Drawer.Description className={SUBTITLES[subtitleVariant]}>
                  {subtitle}
                </Drawer.Description>
              )}
              {/* До содержимого — 16,33 от низа подзаголовка: 9303 — строка контакта с 560 (cap
                  подзаголовка 529), 9315 — чипы с 319,67 (cap 290). Без подзаголовка — 16,67 от низа
                  заголовка: 9320 — первая строка с 481,33 при cap 1-й строки 421,33. У шторок отмены
                  заголовок обрезан до базовой линии — отступ задаёт содержимое. */}
              <div
                className={
                  confirm ? undefined : subtitle === undefined ? 'mt-[16.67px]' : 'mt-[16.33px]'
                }
              >
                {children}
              </div>
            </Drawer.Content>
          </Drawer.Popup>
        </Drawer.Viewport>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
