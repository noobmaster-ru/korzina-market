// HotOffersCard и HotCarousel (PLAN §12.1, §12.5, §12.7): карточка «Горячие предложения» на
// главной без доступа [9326] — пилюля с пламенем, заголовок, шеврон и горизонтальная карусель
// ProductCardCompact. Замеры — measure по ref 9326 (координаты — в историях).
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { ChevronRight, Flame } from 'lucide-react';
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

const FLAME: IconSpec = icons.hotOffersFlame;
const CHEVRON: IconSpec = icons.hotOffersChevron;

export interface HotOffersCardProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** Заголовок (TEXTS.md): «Горячие предложения». */
  title: ReactNode;
  /**
   * Нажатие на заголовок с шевроном. Куда ведёт — [ждём скрин] (§6.2: по умолчанию полный
   * список Hot).
   */
  onOpenAll?: () => void;
  /** HotCarousel с карточками ProductCardCompact. */
  children: ReactNode;
}

export function HotOffersCard({
  title,
  onOpenAll,
  children,
  className,
  ...props
}: HotOffersCardProps) {
  return (
    <section
      className={cx(
        // Замер 9326: карточка 6–384 (378) с 388,33 (§12.5: 388,5; зазор 14 до SubscribeCard),
        // r24, паддинг 15 (пилюля с 21 × 403,33). Низ — под нав-баром, не виден: снизу тоже 15
        // [уточнить]. Фон `hot-card-bg` — градиент `hot-card` (#F7F6F3 → #FDFDFE за 27 px).
        'flex flex-col gap-12 rounded-24 bg-hot-card p-15',
        // Тень `shadow-hot-card`: в §12 не описана, по бокам эталон темнее фона (x 3: #E8EBF0
        // на 420, #DFE3EA на 550), `shadow-card` светлее на 5–8 уровней — JSDoc токена,
        // [уточнить] §12.2.
        'shadow-hot-card',
        className,
      )}
      {...props}
    >
      <h2>
        {/*
         * Строка заголовка — одна кнопка (пилюля, текст, шеврон): доступное имя — заголовок.
         * Высота 30 (пилюля), всё по центру строки: центр пилюли 418,33, шеврона — 418,67.
         */}
        <button
          type="button"
          onClick={onOpenAll}
          className="flex h-30 w-full items-center gap-10 text-left pressable"
        >
          {/*
           * Пилюля 37×30 (§12.5), `recipe-hot-badge-lg` (замер — в JSDoc `gradients.hot-badge-lg`),
           * пламя 18 белое (§12.6): охват 34–45 × 411,67–426 — по центру пилюли.
           */}
          <span
            aria-hidden
            className="flex h-30 w-37 shrink-0 items-center justify-center rounded-pill recipe-hot-badge-lg"
          >
            <Flame size={FLAME.size} strokeWidth={FLAME.strokeWidth ?? iconStroke.width} />
          </span>
          {/*
           * Заголовок: cap «Г» 412–425,33, глифы 69,33–293 — текст через 10 от пилюли (§12.5:
           * «через 12» — до глифа 11,33) [уточнить]. Цвет — замер #202A36 (`text-primary`).
           * Вес — `section-title` 800 (§12.3); эталон плотнее: глифы 223,67 и заливка полосы cap
           * 15039 device px, у 19/1000 в Chrome — 223,67 и 15011, у 19/800 — 214,7 — 1000 только
           * на стенде (компенсация рендера, src/styles.css).
           */}
          <span className={cx('min-w-0 flex-1 truncate type-section-title text-text-primary')}>
            {title}
          </span>
          {/*
           * Шеврон `chevron-right` 24 (§12.6) `text-primary` у правого края контента (369):
           * охват глифа 353,67–361,67 × 411,67–425,67 — бокс 345,67–369,67.
           */}
          <ChevronRight
            aria-hidden
            className="shrink-0 text-text-primary"
            size={CHEVRON.size}
            strokeWidth={CHEVRON.strokeWidth ?? iconStroke.width}
          />
        </button>
      </h2>
      {children}
    </section>
  );
}

export interface HotCarouselProps extends ComponentProps<'div'> {
  /** Карточки ProductCardCompact (или ProductCardCompactSkeleton при загрузке). */
  children: ReactNode;
}

/**
 * Горизонтальная карусель — нативная прокрутка (`overflow-x: auto`), без Embla: по §5.3 Embla —
 * только в чанке товара, а карусель — на главной. На 9326 карусель остановлена между
 * карточками (2-я — с 41,67 при начале карусели 21), то есть без привязки к карточкам:
 * scroll-snap нет [уточнить] по видео (§12.7 Motion).
 *
 * Края гаснут: у правого края цена 4-й карточки светлеет с x ≈333 до 369 (глиф #202A37 →
 * #5D646E на 350, #A9ADB1 на 369 — 65 % фона), слева так же тает обрезок 1-й карточки (рамка
 * фото на x 29,5 — 53 % фона). Это маска прозрачности `mask-carousel-edge`: у края α 0,35
 * (`carousel-edge-fade`), полностью видно с 36 px от края. В §12 её нет — [уточнить].
 *
 * [уточнить] На 9326 контент скрыт с обеих сторон, и гаснут обе. Карусели в начале и в конце
 * прокрутки на скриншотах нет (видео, §12.7). Пока гаснет только та сторона, за которой есть
 * скрытый контент, чтобы не пригашать настоящий: в начале — бейдж Hot и цену 1-й карточки.
 * Сторона — атрибуты `data-overflow-start` / `data-overflow-end` на корне, их выставляет
 * прокрутка: атрибут ставит `--fade-start` / `--fade-end`, которые читает маска. Без атрибута
 * стоп маски у края непрозрачный, и эта сторона не гаснет.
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

export function HotCarousel({ children, className, onScroll, ref, ...props }: HotCarouselProps) {
  const node = useRef<HTMLDivElement | null>(null);
  const [overflow, setOverflow] = useState<Overflow>({ start: false, end: false });

  // Состояние меняется только на границах: прокрутка внутри не перерисовывает карусель.
  const sync = useCallback(() => {
    const el = node.current;
    if (!el) return;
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
  );
}
