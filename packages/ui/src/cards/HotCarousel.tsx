// HotCarousel (PLAN §12.5, §12.7): горизонтальная карусель ProductCardCompact в блоке «ТОП товары
// недели» на главной [9451; прежний вид — «Горячие предложения», 9326] и под ней полоса
// прокрутки. Блок — HomeSection (cards/HomeSection.tsx).
import {
  type ComponentProps,
  type ReactNode,
  type UIEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { cx } from '../lib/cx.ts';
import { useMergedRef } from '../lib/use-merged-ref.ts';

export interface HotCarouselProps extends ComponentProps<'div'> {
  /** Карточки ProductCardCompact (или ProductCardCompactSkeleton при загрузке). */
  children: ReactNode;
}

/**
 * Карусель — нативная прокрутка (`overflow-x: auto`), без Embla: по §5.3 Embla — только в чанке
 * товара, а карусель — на главной. На 9326 и 9451 карусель остановлена между карточками, то есть
 * без привязки к карточкам: scroll-snap нет [уточнить] по видео (§12.7 Motion).
 *
 * Края гаснут: у правого края цена 4-й карточки светлеет с x ≈333 до 369 (глиф #202A37 →
 * #5D646E на 350, #A9ADB1 на 369 — 65 % фона), слева так же тает обрезок 1-й карточки [9326].
 * Это маска прозрачности `mask-carousel-edge`: у края α 0,35 (`carousel-edge-fade`), полностью
 * видно с 36 px от края. В §12 её нет — [уточнить]. Гаснет только та сторона, за которой есть
 * скрытый контент: атрибуты `data-overflow-start` / `data-overflow-end` на корне выставляет
 * прокрутка, они ставят `--fade-start` / `--fade-end`, которые читает маска.
 */
const EDGE_FADE = cx(
  'mask-carousel-edge',
  'data-overflow-start:[--fade-start:var(--color-carousel-edge-fade)]',
  'data-overflow-end:[--fade-end:var(--color-carousel-edge-fade)]',
);

/** Порог «прокручено до края», CSS px: прокрутка дробная (1/3 px), без порога край мигал бы. */
const EDGE_EPSILON = 1;

interface Overflow {
  start: boolean;
  end: boolean;
}

function readOverflow(el: HTMLElement): Overflow {
  const max = el.scrollWidth - el.clientWidth;
  return { start: el.scrollLeft > EDGE_EPSILON, end: el.scrollLeft < max - EDGE_EPSILON };
}

/**
 * Бегунок полосы прокрутки [9451]: ширина — доля видимой части ленты (84,67 из 330,67 при 10
 * карточках), сдвиг — доля прокрутки (150 из 997 — 36,33). Пишется в стиль напрямую: прокрутка
 * не перерисовывает карусель.
 */
function placeThumb(scroller: HTMLElement, thumb: HTMLElement) {
  const track = thumb.parentElement?.clientWidth ?? 0;
  const { scrollWidth, clientWidth, scrollLeft } = scroller;
  const width = scrollWidth > 0 ? Math.min(track, (track * clientWidth) / scrollWidth) : track;
  const max = scrollWidth - clientWidth;
  const offset = max > 0 ? ((track - width) * scrollLeft) / max : 0;
  thumb.style.width = `${width}px`;
  thumb.style.transform = `translateX(${offset}px)`;
}

export function HotCarousel({ children, className, onScroll, ref, ...props }: HotCarouselProps) {
  const node = useRef<HTMLDivElement | null>(null);
  const thumb = useRef<HTMLSpanElement | null>(null);
  const [overflow, setOverflow] = useState<Overflow>({ start: false, end: false });

  // Состояние меняется только на границах: прокрутка внутри не перерисовывает карусель.
  const sync = useCallback(() => {
    const el = node.current;
    if (!el) return;
    if (thumb.current) placeThumb(el, thumb.current);
    const next = readOverflow(el);
    setOverflow((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
  }, []);

  // После каждой отрисовки (сменились карточки, скелетоны → товары) и при смене ширины.
  useLayoutEffect(sync);
  useLayoutEffect(() => {
    const el = node.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [sync]);

  const setRef = useMergedRef(node, ref);

  return (
    <>
      <div
        ref={setRef}
        data-overflow-start={overflow.start ? '' : undefined}
        data-overflow-end={overflow.end ? '' : undefined}
        onScroll={(event: UIEvent<HTMLDivElement>) => {
          sync();
          onScroll?.(event);
        }}
        className={cx(
          // Карточки 124 с шагом 135,67 (§12.5: 135,7; зазор 11,67, в §12.5 — 12), карусель —
          // во всю ширину контента карточки (21–369), обрезка — по её краям.
          'flex gap-[11.67px] overflow-x-auto overscroll-x-contain [scrollbar-width:none]',
          EDGE_FADE,
          className,
        )}
        {...props}
      >
        {children}
      </div>
      {/*
       * Полоса прокрутки [9451]: дорожка 29,33–360 × 409–414 (`scroll-track`, светлее слева;
       * справа 9 до края карусели),
       * бегунок 4 в высоту по центру (`scroll-thumb`, от лайма к синему). От подписей карточек
       * (низ 2-й строки ≈366,5) до дорожки — пусто. Для скринридера — лишняя: прокрутку
       * он объявляет сам.
       */}
      <div aria-hidden className="relative mt-31 mr-9 ml-[8.33px] h-5 rounded-pill bg-scroll-track">
        <span
          ref={thumb}
          className="absolute inset-y-[0.5px] left-0 rounded-pill bg-scroll-thumb"
        />
      </div>
    </>
  );
}
