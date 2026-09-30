// SubscriptionCard + InfoRow (PLAN §12.5 «Настройки», §12.7): карточка подписки на экране
// «Настройки». Два состояния со скриншотов:
// - есть доступ [9305]: «Подписка BAZA», цена «590 ₽ /мес», чип «Оплачен», строки
//   (доступ до, осталось, автопродление, следующее списание) и кнопка «Отменить подписку»;
// - нет доступа [9327]: чип «Неактивен», StateTitle «Нет активного доступа», StateDesc, строки
//   и InfoPlaque вместо кнопки;
// - после отмены автопродления [9444]: чип «Оплачен», на месте цены — «Доступ активен» тем же
//   стилем (переносится из-за чипа), строки и InfoPlaque вместо кнопки.
// Тексты, цена, даты и чип — пропсами (TEXTS.md). Состояния триала, `past_due` и Stars —
// [ждём скрин].
//
// Все тексты и иконки карточки на 9305/9327 ≈0,96 от §12.3/§12.6 (подбор по ширине строк):
// «Подписка BAZA» 12,5 вместо 13, значения 13,4 вместо 14, иконки строк ≈17,3 вместо 18 — так же
// у SecondaryButton (12,55 вместо 13). Геометрия карточки (поля, строки 50, разделители) — как
// в §12.5. [уточнить] PLAN §12.3 / §12.6.
import { type IconSpec, iconStroke, icons } from '@tema/ui-tokens';
import type { LucideIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';

export interface SubscriptionCardProps
  extends Omit<ComponentProps<'section'>, 'children' | 'title'> {
  /** Надзаголовок (TEXTS.md): «Подписка {BRAND}». */
  caption: ReactNode;
  /** Статус справа — StatusChip: «Оплачен» (success), «Неактивен» (neutral). */
  status: ReactNode;
  /**
   * Цена тарифа: «590 ₽» (§12.3 `price-lg`) [9305] — или крупное состояние на её месте тем же
   * стилем, «Доступ активен» [9444]: переносится по ширине, шаг строк 31.
   */
  price?: ReactNode;
  /** Период после цены: «/мес» (§12.3 `per-period`). */
  period?: ReactNode;
  /** Заголовок-состояние вместо цены — StateTitle: «Нет активного доступа» [9327]. */
  title?: ReactNode;
  /** Абзац под заголовком-состоянием — StateDesc [9327]. Отделён разделителями. */
  description?: ReactNode;
  /** Строки InfoRow. */
  children: ReactNode;
  /** Низ карточки: SecondaryButton «Отменить подписку» [9305] или InfoPlaque [9327]. */
  footer?: ReactNode;
}

export function SubscriptionCard({
  caption,
  status,
  price,
  period,
  title,
  description,
  children,
  footer,
  className,
  ...props
}: SubscriptionCardProps) {
  return (
    <section
      className={cx(
        // Замер 9305: 16–374 × 84–460 (на 9327 — 84–531), r 26 (§12.4). Рамка 1 px белая (справа
        // 373–374 и снизу 459–460 — белые; сверху-слева заливка сама почти белая), заливка
        // `gradient-subscription-card` (160deg #FEFEFE → #ECF5FE; замер: (30; 95) #FEFEFE,
        // (360; 95) #FAFBFE, (30; 450) #F1F7FE, (360; 450) #ECF4FE), тень `shadow-card`.
        // Поле 19 с рамкой (§12.5): чип справа — 282–355 × 103–132.
        'flex min-w-0 flex-col rounded-26 border border-white bg-subscription-card p-18 shadow-card',
        className,
      )}
      {...props}
    >
      <div className="flex min-w-0 items-start justify-between gap-12">
        <div className="flex min-w-0 flex-col">
          {/*
           * `type-caption-label` 12,5/800 (§12.3: 13/700–800 — по ширине «Подписка BAZA» замер
           * 12,5, JSDoc токена) [уточнить], `text-muted-2`. Cap 106,33 (§12.5: «+22,7» от верха
           * карточки), базовая линия 115.
           */}
          <p className="mt-[3.2px] type-caption-label text-text-muted-2 trim-cap">{caption}</p>
          {price !== undefined && (
            <div className="mt-[11.53px] type-price-lg text-text-strong trim-cap [word-spacing:-2.33px]">
              {/*
               * `price-lg` 30/900 (§12.3), цвет — замер #182232 (`text-strong`, в §12.3 —
               * primary). «590» 36,67–95 совпал с 30/900; пробел до «₽» на эталоне уже на 2,33
               * («₽» с 100,67, у обычного пробела — с 103,33) [уточнить]. Cap 126,33, базовая
               * линия 148,33.
               */}
              {price}
              {period !== undefined && (
                // `per-period` 14/800 `text-per-period` (§12.3; замер #798594). «/» с 124,33 —
                // через 5,67 после «₽», на той же базовой линии.
                <span className="ml-3 type-per-period text-text-per-period">{period}</span>
              )}
            </div>
          )}
          {title !== undefined && <div className="mt-[10.5px]">{title}</div>}
        </div>
        <div className="shrink-0">{status}</div>
      </div>
      {description !== undefined && (
        // Абзац между разделителями [9327]: разделитель 190 (через 26 после базовой линии
        // заголовка 164), cap абзаца 210,67 (19,5 после разделителя), последняя базовая линия
        // 256, следующий разделитель 281 (через 25).
        <div className="mt-26 border-t border-divider-settings pt-[19.5px] pb-25">
          {description}
        </div>
      )}
      {/*
       * Строки: у каждой разделитель сверху (§12.5: 173 / 224 / 275 / 326 на 9305), первый — через
       * 24,67 после базовой линии цены (148,33 → 173); на 9327 первый — нижний разделитель абзаца.
       */}
      <dl className={cx('flex min-w-0 flex-col', description === undefined && 'mt-[24.67px]')}>
        {children}
      </dl>
      {/*
       * Низ: через 18 после последней строки — кнопка 167×44 по центру (397–441 при конце
       * строк 379) или плашка во всю ширину (454–512 при конце строк 436); до низа карточки — 19.
       */}
      {footer !== undefined && (
        <div className="mt-18 flex min-w-0 flex-col items-center">{footer}</div>
      )}
    </section>
  );
}

export interface InfoRowProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** Иконка Lucide слева: `CalendarDays`, `Clock`, `RefreshCw`. */
  icon: LucideIcon;
  /** Подпись (TEXTS.md): «Доступ активен до», «Осталось», «Автопродление»… */
  label: ReactNode;
  /** Значение справа: дата, «29 дней», «Включено», «Не запланировано». */
  value: ReactNode;
}

/**
 * Строка SubscriptionCard (§12.5): разделитель 1 `divider-settings` сверху и строка min 50
 * с полями 10 — однострочная 50 (содержимое по центру), двустрочная 52 (9305: 327–379,
 * 9327: 282–334, «первая в 2 строки h 53» из §12.5 — вместе с разделителем).
 */
/** Иконка строки: `calendar-days`, `clock`, `refresh-cw`. */
const ROW_ICON: IconSpec = icons.settingsRow;

export function InfoRow({ icon: Icon, label, value, className, ...props }: InfoRowProps) {
  return (
    <div
      className={cx(
        // Поле слева 24 — место иконки 17,33 и зазор 6,67 до подписи (x 35 → 59, §12.5).
        'relative flex min-h-51 min-w-0 items-center border-t border-divider-settings py-10 pl-24',
        className,
      )}
      {...props}
    >
      {/*
       * Подпись с x 59 (§12.5): `type-row-label` 12,5/800/16 `text-label` (в §12.3 13/800 — по
       * ширине «Осталось» 12,5, JSDoc токена) [уточнить]. Значение прижато вправо (до 355):
       * `type-row-value` 13,4/900/16 `text-value` (в §12.3 14/900 — по ширине «Включено»)
       * [уточнить]. Длинные подпись и значение переносятся оба (сжимаются пропорционально
       * ширине, как на 9305 «Следующее / списание» — «26 октября 2026, / 590 ₽»). Зазор 15 [уточнить]:
       * на 9327 «Оплаченный период до» переносится после «Оплаченный» (при зазоре ≤ 12,9 подпись
       * получила бы место и для «период»), а «Следующее списание» и «Не запланировано» (145,72 +
       * 133,86 из 296) стоят в одну строку только при зазоре ≤ 16,4.
       * Тексты подняты на 0,83, а иконка опущена на 0,67 относительно центра строки: у SF на iOS
       * базовая линия в строке 16 выше, чем в Chrome (значение «26» — cap 193,33 против 194,33,
       * подпись — 194 против 194,67; иконка — 191,67–207,33 против 191–206,33). У `<dt>` сдвиг —
       * отрицательным верхним полем с равным нижним (высота строки не меняется), а не `relative`:
       * иконка внутри позиционируется от строки, и `<dt>` не должен становиться её опорным блоком.
       */}
      <dt className="-mt-[0.83px] mb-[0.83px] min-w-0 flex-auto type-row-label text-text-label">
        {/*
         * Иконка — внутри `<dt>`: в `<div>` списка `<dl>` допустимы только dt, dd и
         * script-supporting элементы (WHATWG), `<svg>` рядом с ними — невалидная разметка.
         * Позиция — как у flex-элемента строки: x 35 (поле строки), по центру высоты строки
         * (`top-1/2` минус половина 17,33) и на 0,67 ниже (см. выше). В поток она не входит,
         * поэтому ширина `<dt>` и доли сжатия подписи и значения — прежние.
         * Иконка `accent` (замер #1684FE), `icons.settingsRow` 17,33, а не 18 из §12.6 (и не
         * «≈16 на 9327» — там те же 14,33 × 15,67 у `calendar-days`; JSDoc токена) [уточнить].
         */}
        <Icon
          aria-hidden
          size={ROW_ICON.size}
          strokeWidth={ROW_ICON.strokeWidth ?? iconStroke.width}
          className="absolute top-1/2 left-0 mt-[-7.995px] text-accent"
        />
        {label}
      </dt>
      <dd className="relative top-[-0.83px] ml-15 min-w-0 flex-auto text-right type-row-value text-text-value">
        {value}
      </dd>
    </div>
  );
}
