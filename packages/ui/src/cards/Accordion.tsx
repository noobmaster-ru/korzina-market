// Accordion / AccordionItem (PLAN §12.5 «FAQ», §12.7): карточки вопросов FAQ приложения
// [9306–9313] на Base UI Accordion. Несколько пунктов раскрыты одновременно (`multiple`), тело —
// абзацы `<p>` и маркированные списки `<ul><li>` (TEXTS.md). Раскрытие — высота панели
// `--accordion-panel-height` и поворот шеврона (`duration-accordion` 250 мс, [уточнить]); при reduced
// motion — без анимации.
// Замеры 9306: карточки 16–374 с 131, зазор 10; закрытая — 62 / 64 / 82 (1 / 2 / 3 строки).
import { Accordion as BaseAccordion } from '@base-ui/react/accordion';
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import { ChevronDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { Skeleton } from '../misc/Skeleton.tsx';

export interface AccordionProps<Value = string>
  extends Omit<
    BaseAccordion.Root.Props<Value>,
    'multiple' | 'orientation' | 'loopFocus' | 'className'
  > {
  className?: string;
}

/** Список карточек FAQ: колонка с зазором 10 (§12.5), несколько раскрытых сразу (§12.7). */
export function Accordion<Value = string>({ className, ...props }: AccordionProps<Value>) {
  return (
    <BaseAccordion.Root<Value>
      multiple
      className={cx('flex min-w-0 flex-col gap-10', className)}
      {...props}
    />
  );
}

export interface AccordionItemProps
  extends Omit<ComponentProps<typeof BaseAccordion.Item>, 'children' | 'className'> {
  /** Вопрос (TEXTS.md): «Как оформить заказ?». Переносится, шеврон — по центру. */
  question: ReactNode;
  /** Ответ: абзацы `<p>` и списки `<ul><li>`. */
  children: ReactNode;
  className?: string;
}

export function AccordionItem({ question, children, className, ...props }: AccordionItemProps) {
  const chevron: IconSpec = icons.accordion;
  return (
    <BaseAccordion.Item
      className={cx(
        // Карточка 16–374 (§12.5): рамка 1 px белая по контуру (16–17, 373–374; сверху 131–132),
        // заливка `faq-card-bg` #FCFDFD (замер точно), r `faq-card` 20 (§12.4: ≈20,5), тень
        // `shadow-card` — в зазорах 10 между карточками #E0E5ED.
        'min-w-0 rounded-faq-card border border-white bg-faq-card-bg shadow-card',
        className,
      )}
      {...props}
    >
      <BaseAccordion.Header className="m-0">
        <BaseAccordion.Trigger
          className={cx(
            // Шапка карточки: вопрос по центру высоты по cap и базовой линии, шеврон по центру.
            // Закрытая карточка 62 / 64 / 82 (§12.5) — это min 60 и поля 17,07 до cap / от
            // базовой линии (строки по 18): 2 строки — 27,87 + 34,14 = 62, 3 — 45,87 + 34,14 = 80
            // (плюс рамка 2). Поля: слева 15 (глиф «К» с 33), справа 15 (шеврон до 358).
            'group flex min-h-60 w-full min-w-0 items-center py-[17.07px] pr-15 pl-15 text-left pressable',
            // [уточнить] Недоступный пункт — скриншота нет (§12.7): шапка приглушена.
            'data-disabled:opacity-50',
          )}
        >
          {/*
           * `faq-q` 14/900 / 18px `text-primary` (§12.3). Эталон шире: «Как оформить заказ?»
           * 33–195,33, у 14/900 в Chrome — 33–192 — трекинг 0,2 только на стенде (src/styles.css).
           * Правый край текста — 322 (шеврон 338 минус зазор 16): «Подписка оплачивается один раз
           * или» (до 319) помещается, а «Почему поставщик не отвечает сразу?» и «Безопасно ли
           * заказывать через БАЗУ?» (≈326) переносятся — как на 9312.
           */}
          <span className="min-w-0 flex-1 text-text-primary type-faq-q trim-cap">{question}</span>
          {/*
           * `chevron-down` 20 `accent` (§12.6); раскрытый — повёрнут на 180° (на скриншотах —
           * `chevron-up`, глиф тот же): 342–354 × 158,67–165,33 при шапке 132–192. Поворот —
           * вместе с раскрытием панели, та же длительность 250 мс (см. панель ниже).
           */}
          <ChevronDown
            aria-hidden
            size={chevron.size}
            strokeWidth={chevron.strokeWidth ?? iconStroke.width}
            className="ml-16 shrink-0 text-accent transition-transform duration-accordion ease-standard group-data-panel-open:rotate-180 motion-reduce:transition-none"
          />
        </BaseAccordion.Trigger>
      </BaseAccordion.Header>
      <BaseAccordion.Panel
        className={cx(
          // Раскрытие — высота панели и поворот шеврона, кривая `ease-standard` (§12.7: «системные
          // кривые»), `duration-accordion` 250 мс (`durations.accordion`). Длительности в §12.7 нет —
          // значение по умолчанию, не замер; видео-референса раскрытия пока нет (§12.7, §19 п. 29)
          // — число сверить по нему [уточнить].
          'h-(--accordion-panel-height) overflow-hidden transition-[height] duration-accordion ease-standard',
          'data-ending-style:h-0 data-starting-style:h-0 motion-reduce:transition-none',
        )}
      >
        <div
          className={cx(
            // Ответ сразу под шапкой: cap первой строки 196 (§12.5: первая базовая линия +75 от
            // верха карточки — 206), от последней базовой линии до низа карточки 20,77 (376,9 →
            // 397,67; §12.5: «низ +16» — от низа выносных). Поля до cap / от базовой линии
            // (`trim-cap` на первой и последней строке ответа). Низ — 20,1 (+0,33): по высотам
            // раскрытых карточек на 9306–9313 (266,67 / 265 / 182 / 180 / 226 / 161 / 201) при 19,77
            // пункты 2–7 выходили на 0,33 (пункт 5 — на 0,67) ниже эталона, и к 9312 сдвиг
            // набирался до 2 px; с 20,1 пункт 1 на 0,33 выше, пункт 5 — на 0,33 ниже, остальные
            // точно (у iOS высоты строк округляются иначе). Справа 14 (текст 32–359, 327): в Chrome
            // «рекомендуем выбирать поставщиков с сайтом,» занимает 326,47 и должна поместиться
            // [9307: до 355,67], а «транспортные компании. Цена зависит от веса,» (327,74) — нет
            // [9310: «веса,» на следующей строке].
            'pt-4 pr-14 pb-[20.1px] pl-15 trim-cap',
            // `faq-a` 14/500 / 19px `text-answer` (§12.3). Слова совпали по ширине, а пробелы на
            // эталоне уже на ≈0,7 («БАЗА — это каталог поставщиков, а не»: 33–293,67 против
            // 33,33–298 в Chrome) — `word-spacing` −0,7 [уточнить].
            'text-text-answer type-faq-a [word-spacing:-0.7px]',
            // Блоки ответа через 8: базовые линии 225 → 252 (абзац → список) и 330,33 → 357,9.
            '[&>*+*]:mt-8',
            // Список: строки 19,6 (§12.3 «≈19,6»; базовые линии 252 / 271,67 / 291 / 310,67 /
            // 330,33), текст с x 72 (глиф с 73), маркер Ø4 `text-answer` на x 57 (57–61), центр —
            // на 4 выше базовой линии (246–250 при базовой линии 252).
            '[&_li]:relative [&_li]:pl-40 [&_li]:leading-[19.6px]',
            "[&_li]:before:absolute [&_li]:before:top-[9px] [&_li]:before:left-25 [&_li]:before:size-4 [&_li]:before:rounded-round [&_li]:before:bg-current [&_li]:before:content-['']",
          )}
        >
          {children}
        </div>
      </BaseAccordion.Panel>
    </BaseAccordion.Item>
  );
}

export interface AccordionItemSkeletonProps extends Omit<ComponentProps<'div'>, 'children'> {}

/**
 * Загрузка FAQ (§12.7 loading): закрытая карточка в 1 строку — 62 [9306]: рамка, заливка, радиус,
 * тень и шапка min 60 — как у AccordionItem; на месте вопроса — скелетон строки. Занятость
 * сообщает список (`aria-busy`). [уточнить] Скриншота нет: строка 70 % × 14 — как у скелетонов
 * SupplierRow (классы общие — стили не растут, бюджет CSS §5.3).
 */
export function AccordionItemSkeleton({ className, ...props }: AccordionItemSkeletonProps) {
  return (
    <div
      aria-hidden
      className={cx(
        'min-w-0 rounded-faq-card border border-white bg-faq-card-bg shadow-card',
        className,
      )}
      {...props}
    >
      <div className="flex min-h-60 items-center pr-15 pl-15">
        <Skeleton className="h-14 w-[70%] rounded-pill" />
      </div>
    </div>
  );
}
