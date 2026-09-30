// SupplierHeaderCard (PLAN §12.5, §12.7): шапка страницы поставщика [9317] — пилюля «Назад»,
// портретный аватар, имя и описание. Шапки экрана на этой странице нет: карточка — первая
// на экране, имя — заголовок страницы (h1).
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import type { CarouselPhoto } from '../lib/photo.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';
import { BackPill } from '../navigation/BackPill.tsx';
import { SupplierAvatar } from './SupplierAvatar.tsx';

export interface SupplierHeaderCardProps extends Omit<ComponentProps<'section'>, 'children'> {
  /** Имя поставщика (контент): до 2 строк. */
  name: ReactNode;
  /** Описание поставщика; нет — блока нет. */
  description?: ReactNode;
  /**
   * Аватар (пресет `supplier-hero`, §5.4): адрес или источники `<picture>`; нет — плейсхолдер
   * `store`. Шапка — первый экран страницы: картинка грузится сразу (§5.3).
   */
  avatarSrc?: CarouselPhoto | null;
  /** Пропорции аватара, ширина / высота (`avatar {w, h}`, §6.2); не задано — как на 9317. */
  avatarAspectRatio?: number;
  /** Подпись пилюли (TEXTS.md): «Назад». */
  backLabel: ReactNode;
  onBack?: () => void;
}

/** Карточка шапки: общая для SupplierHeaderCard и её скелетона. */
const CARD = cx(
  // 16–374 × 21,67–239 (§12.5: 22–238,7), r-24 (§12.4).
  'flex flex-col items-start rounded-24',
  // Фон `bg-supplier-header` (x 300/365): #FEFEFE сверху, #FCFDFD на 210–215, дальше темнеет
  // до ровного #F7F8FA на 231,67–237; у `surface` → `surface-soft` низ светлее на 4–5 уровней
  // (JSDoc градиента), [уточнить].
  'bg-supplier-header',
  // Фаска — как `bevel` (рамка 1 px белая, фон под рамкой, линия снизу), но низ темнее вместе
  // с фоном: линия 237–238 — `supplier-header-bevel-line` #E9EDF1 (у `bevel-line` #EEF1F6), рамка
  // 238–239 — `supplier-header-border-bottom` #F7F9F9 (у `bevel` белая). С `bevel` перепад фона
  // к линии — 9 уровней, ниже порога границ, у эталона — 14. [уточнить]
  'border border-white border-b-supplier-header-border-bottom bg-origin-border',
  'inset-shadow-supplier-header-bevel',
  // Тень `shadow-supplier-header` тяжелее `shadow-card` (§12.2): под карточкой на эталоне
  // #D5DAE0 (у `shadow-card` — #E5E9F0, Δ15), поля сбоку темнее на 9–10 уровней, над карточкой —
  // на 4–5; подбор по 22 точкам профиля — rms 1,1, max 3 уровня. [уточнить] PLAN §12.2.
  'shadow-supplier-header',
  // Поля: пилюля в (32,67; 38,33) и аватар с x 32,67 — 16,67 от края вместе с рамкой. Нижнее
  // поле — у карточки и скелетона (WITH_DESCRIPTION / WITHOUT_DESCRIPTION).
  'px-[15.67px] pt-[15.67px]',
);

/** Снизу — 18,9 от низа 2-й строки описания (220,1) до низа карточки [9317]. */
const WITH_DESCRIPTION = 'pb-[17.9px]';

/**
 * Без описания [9462] карточка короче на 42, а не на высоту блока описания (13,77 + 2 × 21):
 * зазор 13,77 под аватаром остаётся — снизу 31,67 (низ карточки 197 при аватаре до 164,33).
 */
const WITHOUT_DESCRIPTION = 'pb-[31.67px]';

export function SupplierHeaderCard({
  name,
  description,
  avatarSrc,
  avatarAspectRatio,
  backLabel,
  onBack,
  className,
  ...props
}: SupplierHeaderCardProps) {
  const hasDescription = description !== undefined && description !== null;
  return (
    <section
      className={cx(CARD, hasDescription ? WITH_DESCRIPTION : WITHOUT_DESCRIPTION, className)}
      {...props}
    >
      <BackPill onClick={onBack}>{backLabel}</BackPill>
      {/* Аватар 94,33–164,33 — на 18 ниже пилюли (низ 76,33). Имя — по центру аватара по высоте
          (блок 2 строк 107,1–151,1 при центре аватара 129,33), глифы с x 97,67: зазор 14. */}
      <div className="mt-18 flex w-full items-center gap-14">
        <SupplierAvatar src={avatarSrc} priority shape="portrait" aspectRatio={avatarAspectRatio} />
        {/* Имя `type-supplier-page-name` 21,33/900/22 — замер (в §12.5 `title-md` 20/900: cap
            14,67 против 14,1 — JSDoc токена), [уточнить]. Шаг строк 22 (базовые линии 125,33 /
            147,33), `text-primary`. */}
        {/* Блок имени на эталоне на 1 px выше центра аватара (cap 110 против 111 у центрованного
            блока) — сдвиг без влияния на раскладку. */}
        <h1 className="min-w-0 -translate-y-1 type-supplier-page-name text-text-primary">{name}</h1>
      </div>
      {hasDescription && (
        // Описание `text-body` (#2B3440 точно), шаг строк 21: cap 183,33, базовые линии 194,67 /
        // 215,67 — строка на 13,77 ниже аватара; глифы с x 33,67. `type-supplier-page-desc` —
        // 16/500/21 (§12.3); кегль 16,33 только на стенде (компенсация рендера, src/styles.css).
        <p className="mt-[13.77px] type-supplier-page-desc text-text-body">{description}</p>
      )}
    </section>
  );
}

export interface SupplierHeaderCardSkeletonProps
  extends Omit<ComponentProps<'section'>, 'children'> {
  /** Подпись пилюли (TEXTS.md): «Назад» — назад можно и во время загрузки. */
  backLabel: ReactNode;
  onBack?: () => void;
}

/**
 * Загрузка шапки (§12.7 loading, данные — `GET /v1/suppliers/:id`): та же карточка и «Назад»,
 * скелетоны на боксах портрета (49,67×70, как у аватара 9317), двух строк имени и двух строк
 * описания. [уточнить] Вид загрузки на скриншотах не виден: длины строк — по 9317.
 */
export function SupplierHeaderCardSkeleton({
  backLabel,
  onBack,
  className,
  ...props
}: SupplierHeaderCardSkeletonProps) {
  return (
    <section aria-busy className={cx(CARD, WITH_DESCRIPTION, className)} {...props}>
      <BackPill onClick={onBack}>{backLabel}</BackPill>
      <div className="mt-18 flex w-full items-center gap-14">
        <Skeleton className="h-70 w-[49.67px] rounded-supplier-avatar" />
        {/* Две строки имени: шаг 22, cap 14,67. */}
        <span className="flex min-w-0 flex-1 flex-col gap-8">
          <Skeleton className="h-14 w-[85%] rounded-pill" />
          <Skeleton className="h-14 w-[50%] rounded-pill" />
        </span>
      </div>
      {/* Две строки описания: шаг 21, cap 11,33 — бруски 12 с зазором 9. */}
      <span className="mt-[13.77px] flex w-full flex-col gap-9 py-[4.5px]">
        <Skeleton className="h-12 w-[95%] rounded-pill" />
        <Skeleton className="h-12 w-[40%] rounded-pill" />
      </span>
    </section>
  );
}
