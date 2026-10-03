// AppHeader (PLAN §12.1, §12.5, §12.6, §12.7): синий хедер главной — декор, логотип, кнопка
// избранного со счётчиком (HeroFavButton) и hero-поиск. Эталоны: 9294, 9326 (развёрнут), 9319
// (поиск с введённым текстом) и 9325 (свернут при прокрутке — CollapsingHeroHeader из §12.7).
// Декор и логотип — ассеты заказчика (§12.0, решение 8): здесь только слоты с заглушками.
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { Heart } from 'lucide-react';
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';
import { SearchField, type SearchFieldProps } from '../controls/SearchField.tsx';
import { cx } from '../lib/cx.ts';
import { useMergedRef } from '../lib/use-merged-ref.ts';
import { Badge } from '../misc/Badge.tsx';

/**
 * Сворачивание [9325], §12.5: поиск из 65 уезжает в 13,67 и там закрепляется — хедер `sticky`
 * с `top: -51,33` (65 − 13,67). Логотип и кнопка избранного уходят вверх вместе со строкой.
 */
const COLLAPSE_BY = 51.33;

/**
 * Прогресс сворачивания 0…1 в CSS-переменной `--collapse` на корне: от него зависят низ синей
 * полосы и радиус скругления. Хедер — первый элемент прокручиваемого экрана главной, поэтому
 * прогресс — это прокрутка ближайшего скролл-контейнера (или окна), делённая на 51,33.
 * Переменная ставится напрямую в DOM, без ререндера React на каждый кадр прокрутки.
 */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let node = el.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node);
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') return node;
  }
  return null;
}

function useCollapse(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const scroller = scrollParent(el);
    const target: HTMLElement | Window = scroller ?? window;
    const read = () =>
      scroller ? scroller.scrollTop : (document.scrollingElement?.scrollTop ?? window.scrollY);
    const update = () => {
      const progress = Math.min(Math.max(read() / COLLAPSE_BY, 0), 1);
      el.style.setProperty('--collapse', String(progress));
      el.dataset.state = progress >= 1 ? 'collapsed' : 'expanded';
    };
    update();
    target.addEventListener('scroll', update, { passive: true });
    return () => target.removeEventListener('scroll', update);
  }, [ref]);
}

export interface HeroFavButtonProps
  extends Omit<ComponentProps<'button'>, 'children' | 'aria-label'> {
  /** Число в избранном: товары + поставщики (§3.6). */
  count: number;
  /** Текста у кнопки нет, поэтому подпись для скринридера обязательна. */
  'aria-label': string;
}

/**
 * HeroFavButton (§12.6): белое сердце без подложки и счётчик `Badge hero`.
 *
 * Сердце — замер 9294 (`measure row/col`): внешний контур 338,8–(под счётчиком) × 21,5–48,4,
 * толщина линии по горизонтали у левого края 4,0 px. Lucide `heart` (охват 20×17 в сетке 24)
 * даёт такие числа при size 32,33 и strokeWidth 3 (масштаб 1,347: высота 26,94, линия 4,04) —
 * `icons.heroFav`. [уточнить] В §12.6 — size 22 и strokeWidth 3,5: это сердце высотой 18,8
 * с линией 3,2 px — на скриншоте оно в полтора раза крупнее. Бокс сердца — (338; 18), счётчик —
 * в (12,33; 6,67) от его угла (`sizes.heroFavButton.counter`): белая пилюля 350,33–373,67 ×
 * 24,67–44 и кольцо 1,33 снаружи (Badge hero).
 */
const HERO_HEART: IconSpec = icons.heroFav;

export function HeroFavButton({
  count,
  type = 'button',
  className,
  'aria-describedby': describedBy,
  ...props
}: HeroFavButtonProps) {
  // Число на кнопке — описание, а не часть имени: имя задаёт приложение (`aria-label`), счётчик
  // скринридер читает после него («Избранное, кнопка, 4»). Формат подписи с числом в TEXTS.md
  // не задан, поэтому строку не склеиваем [уточнить].
  const badgeId = useId();
  return (
    <button
      type={type}
      aria-describedby={[describedBy, badgeId].filter(Boolean).join(' ')}
      className={cx(
        // Бокс по сердцу; область нажатия расширена до ≈44 невидимым псевдоэлементом.
        'relative size-[32.33px] shrink-0 text-white pressable',
        "after:absolute after:-inset-6 after:content-['']",
        // [уточнить] disabled на скриншотах нет (§12.7): сердце полупрозрачное.
        'disabled:opacity-60',
        className,
      )}
      {...props}
    >
      <Heart
        aria-hidden
        className="absolute top-0 left-0"
        size={HERO_HEART.size}
        strokeWidth={HERO_HEART.strokeWidth ?? iconStroke.width}
      />
      <Badge
        id={badgeId}
        variant="hero"
        count={count}
        className="absolute top-[6.67px] left-[12.33px]"
      />
    </button>
  );
}

/**
 * Заглушка логотипа: название «Корзина» в `brand-lime` по центру слота ≈97×28 (§12.5). Логотип
 * конкурента на эталонах — «BAZA» 146,67–243,33 × 20–48,33; в сверке он под маской манифеста.
 * Кегль заглушки (24/900) — не из дизайна: её заменит SVG-ассет заказчика [ждём ассет].
 */
function LogoStub() {
  return (
    <span className="flex size-full items-center justify-center text-[24px] leading-none font-black text-brand-lime">
      Корзина
    </span>
  );
}

export interface AppHeaderProps extends Omit<ComponentProps<'header'>, 'children'> {
  /** Логотип — ассет заказчика (SVG), в слоте ≈97×28. По умолчанию — заглушка «Корзина». */
  logo?: ReactNode;
  /**
   * Декор хедера — SVG-ассет заказчика цвета `hero-decor` (§12.1): слой под логотипом и поиском,
   * обрезан по форме хедера. [ждём ассет] По умолчанию пусто: ровный `brand-blue`.
   */
  decor?: ReactNode;
  /** Счётчик у сердца: товары + поставщики в избранном. */
  favoritesCount: number;
  /** Подпись кнопки избранного для скринридера. */
  favoritesLabel: string;
  onFavoritesClick?: ComponentProps<'button'>['onClick'];
  /**
   * Пропсы hero-поля: плейсхолдер «Поиск» (TEXTS.md), value/onChange, onFocus и т. п.
   * Обязательны: без плейсхолдера у поля не будет доступного имени.
   */
  search: Omit<SearchFieldProps, 'variant'>;
}

export function AppHeader({
  logo,
  decor,
  favoritesCount,
  favoritesLabel,
  onFavoritesClick,
  search,
  className,
  style,
  ref: outerRef,
  ...props
}: AppHeaderProps) {
  // Корню нужен свой ref (сворачивание), а внешний `ref` из пропсов склеивается с ним.
  const ref = useRef<HTMLElement>(null);
  useCollapse(ref);
  const mergedRef = useMergedRef(ref, outerRef);
  return (
    <header
      ref={mergedRef}
      className={cx(
        // Хедер 0–138 (§12.5, замер 9294: синий до 137, строка 137–138 — край со скруглением).
        // Закреплён сверху со сдвигом −51,33 (z-sticky, §5.1): в свернутом виде видна полоса
        // с поиском. Нижние 3,33 px корня в свернутом виде прозрачны и пропускают касания.
        'pointer-events-none sticky top-[-51.33px] z-sticky h-138 w-full shrink-0',
        className,
      )}
      style={{ '--collapse': 0, ...style } as CSSProperties}
      {...props}
    >
      <div
        className={cx(
          // Синяя подложка `brand-blue` со скруглением низа. Развёрнут [9294]: низ 138, радиус
          // `r-30` (§12.4: замер 29,4; по краю 9294 — 29,0–29,3). Свернут [9325]: низ полосы
          // 83,33 — на 3,33 выше, чем дал бы один сдвиг (86,67), радиус 23
          // (`radius-hero-collapsed`, замер по краю на x 5: 74,67–75). Между ними — по прогрессу.
          'pointer-events-auto absolute inset-x-0 top-0 overflow-hidden bg-brand-blue',
          'bottom-[calc(3.33px*var(--collapse))]',
          'rounded-b-[calc(var(--radius-30)+(var(--radius-hero-collapsed)-var(--radius-30))*var(--collapse))]',
          // Замер 9294: по нижнему краю и скруглению — строка 1 px темнее (`hero-edge`: #0979F2 на
          // #0A80FB, чёрный α 0,045); на свернутой полосе 9325 её нет — гасим по прогрессу.
          // [уточнить] — в PLAN §12.1 края нет.
          'inset-shadow-[0_-1px_0_color-mix(in_srgb,var(--color-hero-edge)_calc(100%*(1-var(--collapse))),transparent)]',
        )}
      >
        {decor}
      </div>
      {/* Лого ≈97×28 по центру, top 20 (§12.5). */}
      <div className="absolute top-20 left-[calc(50%-48.5px)] h-28 w-97">
        {logo ?? <LogoStub />}
      </div>
      {/* Сердце: бокс в (338; 18) — справа 19,67 (кольцо счётчика кончается на 375, §12.5 «16»). */}
      <div className="pointer-events-auto absolute top-18 right-[19.67px] flex">
        <HeroFavButton
          count={favoritesCount}
          aria-label={favoritesLabel}
          onClick={onFavoritesClick}
        />
      </div>
      {/* Поиск 358×60 на 65–125, поля 16 (§12.5). */}
      <div className="pointer-events-auto absolute top-65 right-16 left-16 flex flex-col">
        <SearchField {...search} variant="hero" />
      </div>
    </header>
  );
}
