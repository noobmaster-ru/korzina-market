// SubscribeCard (PLAN §12.1, §12.5, §12.7): жёлтая карточка «Вы находитесь в пробной версии…»
// с кнопкой «Оформить подписку» — на месте InfoCard на главной без доступа [9326]. Оболочка
// (фон, углы, блик, тень) — общая с InfoCard. Кнопка откроет шторку оплаты (решение 11,
// этапы 3 и 5): здесь только `onSubscribe`.
import type { ComponentProps, ReactNode } from 'react';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { cx } from '../lib/cx.ts';
import { NOTICE_CARD } from './InfoCard.tsx';

export interface SubscribeCardProps extends Omit<ComponentProps<'section'>, 'title'> {
  /** Заголовок (TEXTS.md): «Вы находитесь в пробной версии приложения {BRAND}» (⚠️ конфликт #5). */
  title: ReactNode;
  /** Текст (TEXTS.md): «Чтобы получить доступ к полной версии приложения…». */
  children: ReactNode;
  /** Подпись кнопки (TEXTS.md): «Оформить подписку». */
  action: ReactNode;
  /** Нажатие на кнопку: шторка оплаты в Mini App (CLAUDE.md, решение 11). */
  onSubscribe?: () => void;
}

export function SubscribeCard({
  title,
  children,
  action,
  onSubscribe,
  className,
  ...props
}: SubscribeCardProps) {
  return (
    <section
      className={cx(
        // Замер 9326: карточка 10–380 × 148–374,33 (370×226,33; §12.5: до 374, паддинги
        // 18 / 16 / 19). Высота — по содержимому. Паддинги по замеру, [уточнить] §12.5:
        // - сверху 17,67: cap «В» первой строки 170, базовая линия 185;
        // - по бокам 15,67 — по краю бокса, а не глифа: светлый край кнопки на 25,67 (row 333,
        //   --tol 0), как правый край плашки InfoCard. Глифы на эталоне с 26,33–26,67, в Chrome —
        //   на 0,33 правее: боковой отступ глифа, 1 device px;
        // - снизу 17,67: низ кнопки 356,67 (кнопка 47, а не 44 из §12.5 — см. PrimaryButton),
        //   до низа карточки 17,67.
        'flex flex-col items-start pt-[17.67px] px-[15.67px] pb-[17.67px]',
        NOTICE_CARD,
        className,
      )}
      {...props}
    >
      {/*
       * Заголовок, 2 строки: базовые линии 185 и 208 (lh 23, как `subscribe-title`). Цвет — замер
       * #172131 (§12.1 `subscribe-title`). Размер `type-subscribe-title` 21 — замер cap «В» 15,0
       * (у 22 px в Chrome — 15,67; JSDoc токена), [уточнить]. Строка «Вы находитесь в пробной» —
       * глифы 281,33 и заливка полосы cap 20345 device px: у 21/1000 — 280,33 и 20207, у 22/800 —
       * 279,67 и 17423. Вес — `subscribe-title` 800 (§12.3); 1000 — только на стенде
       * (компенсация рендера, src/styles.css).
       */}
      <h2 className="type-subscribe-title text-subscribe-title">{title}</h2>
      {/*
       * Текст, 4 строки: cap первой 226,67, базовые линии 238 … 295 (lh 19, `subscribe-text`).
       * Цвет — замер #303946 (`subscribe-text`). Зазор до заголовка — 11. Вес — `subscribe-text`
       * 700 (§12.3); эталон плотнее: «Чтобы получить доступ к полной» — глифы 275,0 и заливка
       * 12187; в Chrome у 700 — 265,7 и 10329, у 800 — 271,3 и 11462, у 900 — 277,0 и 12581 —
       * 860 только на стенде (компенсация рендера, src/styles.css). С 700 в Chrome «версии»
       * встаёт в 1-ю строку.
       */}
      <p className={cx('mt-11 type-subscribe-text text-subscribe-text')}>{children}</p>
      {/*
       * «Оформить подписку» — PrimaryButton cta, ширина по содержимому: рамка 25,67–229 ×
       * 309,67–356,67, левый край — по паддингу. Зазор до текста — ≈11 (§12.5: ≈12).
       */}
      <PrimaryButton variant="cta" className="mt-11" onClick={onSubscribe}>
        {action}
      </PrimaryButton>
    </section>
  );
}
