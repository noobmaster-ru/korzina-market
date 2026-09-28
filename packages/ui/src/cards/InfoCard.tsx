// InfoCard (PLAN §12.5, §12.7): жёлтая карточка «ВАЖНО!» на главной с доступом [9294] —
// заголовок, плашка ImportantPill справа и абзац. Тот же фон, углы, блик и тень — у SubscribeCard
// (режим без доступа [9326]): оболочка `NOTICE_CARD` общая. Замеры — measure по ref 9294.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { ImportantPill } from '../misc/ImportantPill.tsx';

/**
 * Оболочка жёлтых карточек (InfoCard, SubscribeCard). Замер 9294 и 9326 одинаков:
 * - фон `gradient-notice` (замер — в JSDoc `gradients.notice`);
 * - углы r22 (§12.4: 21,3–21,8);
 * - верхняя строка 1px светлее заливки (148–149: #FFFCE8 над #FFF5BC, #FEFDED над #FFF9CD) —
 *   белый α 0,65 поверх градиента, `inset-shadow-notice`; по бокам и снизу линии нет. В §12.1
 *   блика нет — [уточнить];
 * - тень `shadow-notice` — геометрия `shadow-card` (0 15px 30px, §12.2), но тёплая: под
 *   карточкой эталон #E3E5E5 против #E3E7EF у `shadow-card` — JSDoc токена, [уточнить] §12.2.
 */
export const NOTICE_CARD = 'rounded-22 bg-notice shadow-notice inset-shadow-notice';

export interface InfoCardProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** Заголовок (TEXTS.md): «{BRAND} — это платформа доступа к поставщикам.» */
  title: ReactNode;
  /** Текст плашки в правом верхнем углу (TEXTS.md): «ВАЖНО!». Карточки без плашки на скриншотах нет. */
  badge: ReactNode;
  /** Абзац (TEXTS.md): «Все заказы, оплата и доставка происходят напрямую…». */
  children: ReactNode;
}

export function InfoCard({ title, badge, children, className, ...props }: InfoCardProps) {
  return (
    <section
      className={cx(
        // Замер 9294: карточка 10–380 × 148–351 (370×203, §12.5: h 203, паддинг 16). Высота —
        // по содержимому: 16,33 + заголовок 3×22 + 10 + абзац 5×19,04 + 15,33 ≈ 203.
        // Паддинг — по краям боксов, а не глифов (боковой отступ глифа зависит от рендера),
        // [уточнить] §12.5 «паддинг 16»:
        // - сверху 16,33: верх плашки — 164,33;
        // - по бокам 15,67: правый край плашки — 364,33; слева бокса нет, берём так же — как
        //   у SubscribeCard, где левый край кнопки на 25,67. Глифы «B» и «В» на эталоне с 26,67,
        //   в Chrome — с 27,0: 1 device px, это боковой отступ глифа;
        // - снизу 15,33: низ карточки 351 при cap последней строки 320,67.
        'flex flex-col pt-[16.33px] px-[15.67px] pb-[15.33px]',
        NOTICE_CARD,
        className,
      )}
      {...props}
    >
      <div className="flex items-start gap-12">
        {/*
         * Заголовок `title-md` 20/900/1.1 (§12.3; на стенде — вес компенсации рендера, src/styles.css):
         * cap «B» 168,33–182 (в 20,33
         * от верха карточки), строки через 22. Цвет — замер #202A36, это `text-primary` (§12.3 для `title-md`), а не
         * `text-strong`. Ширина — до плашки: «доступа к поставщикам.» не помещается, заголовок
         * идёт в 3 строки, как на скриншоте.
         */}
        <h2 className="min-w-0 flex-1 type-title-md text-text-primary">{title}</h2>
        {/* «ВАЖНО!» — замер 286,33–364,33 × 164,33–187,33: 16,33 от верха, 15,67 от правого края. */}
        <ImportantPill>{badge}</ImportantPill>
      </div>
      {/*
       * Абзац `body` 16/500/1.19 (§12.3; на стенде — вес компенсации рендера, src/styles.css):
       * cap первой строки 244,33, строки через 19
       * (базовые линии 255,67 … 312,67). Цвет `text-body-notice` — замер #303946, как в §12.1
       * («`#303946` в InfoCard»), а не `text-body` #2B3440. Зазор до заголовка — 10.
       */}
      <p className="mt-10 type-body text-text-body-notice">{children}</p>
    </section>
  );
}
