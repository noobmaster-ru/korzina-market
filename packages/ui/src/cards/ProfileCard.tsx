// ProfileCard (PLAN §12.5 «Профиль», §12.6, §12.7): карточка пользователя на экране «Профиль»
// [9296] — фото из Telegram, имя и чипы платформы и @username. Над карточками экрана —
// ProfileHeading: надзаголовок «Личный кабинет» и заголовок «Профиль» (§12.5: cap 26 и 49, x 18).
// Замеры 9296: карточка 16–374 × 96–190 (h 94), фото 33–93 × 113–173.
import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx.ts';
import { type CarouselPhoto, PhotoImage } from '../lib/photo.tsx';
import { Chip } from '../misc/Chip.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';

interface ProfileCardDataProps {
  loading?: false | undefined;
  /** Имя из Telegram (`first_name last_name`): одна строка, длинное режется «…». */
  name: string;
  /**
   * Фото профиля (пресет `avatar`, §5.4): адрес или источники `<picture>` — AVIF, затем WebP.
   * Нет фото — пустая заглушка (решение заказчика 28.09.2026).
   */
  avatarSrc?: CarouselPhoto | undefined;
  /** Подпись чипа платформы (TEXTS.md): «Telegram». */
  platformLabel: ReactNode;
  /** «@username»; нет username в Telegram — чипа нет [уточнить]. */
  username?: ReactNode;
}

interface ProfileCardLoadingProps {
  /**
   * [уточнить] Загрузка (§12.7 loading, скриншота нет): та же карточка, на местах фото, имени
   * и чипов — скелетоны тех же боксов; данных пользователя ещё нет.
   */
  loading: true;
  name?: undefined;
  avatarSrc?: undefined;
  platformLabel?: undefined;
  username?: undefined;
}

export type ProfileCardProps = Omit<ComponentProps<'section'>, 'children'> &
  (ProfileCardDataProps | ProfileCardLoadingProps);

/** Фото 60×60, r 20 (§12.6; замер: строка 113,33 — фото с x 48,5, строка 118 — с 39,67). */
const AVATAR_BOX = 'size-60 shrink-0 rounded-20';

/**
 * Имя: `title-xl` (§12.3), одна строка + «…» — общий бокс строки и её скелетона. Трекинг
 * компенсации рендера — только на стенде (src/styles.css).
 */
const NAME = 'text-text-strong type-title-xl trim-cap';

export function ProfileCard({
  loading = false,
  name,
  avatarSrc,
  platformLabel,
  username,
  className,
  ...props
}: ProfileCardProps) {
  return (
    <section
      aria-busy={loading || undefined}
      className={cx(
        // Замер 9296: 16–374 × 96–190 — h 94 (§12.6), r 24 (§12.4). Рамка 1 px белая по всему
        // контуру и ещё строка белого под верхней рамкой (96–98 белое, справа и снизу — 1 px):
        // `inset-shadow-card-highlight` [уточнить] — в §12.1 такой фаски нет. Заливка
        // `gradient-surface-tint` (135deg #FEFFFF → #F0F8FE) совпала с замером в пределах
        // ±1 уровня: (100; 99) #FCFDFE, (330; 99) #F5FAFE, (360; 150) #F2F8FE. Тень — `shadow-card`.
        'flex h-94 min-w-0 items-center gap-14 rounded-24 border border-white bg-surface-tint pr-16 pl-16 shadow-card inset-shadow-card-highlight',
        className,
      )}
      {...props}
    >
      {loading ? <Skeleton className={AVATAR_BOX} /> : <ProfileAvatar src={avatarSrc} />}
      {/*
       * Колонка текста: левый край 107 (фото 93 + зазор 14 — начало чипа «Telegram»). По высоте
       * она не центрирована: базовая линия имени — 134,67 (cap «K» 118), верх чипов — 146,67.
       * Отступ сверху считается до cap-height (`trim-cap`), поэтому колонка прижата к верху.
       */}
      <div className="flex min-w-0 flex-1 flex-col self-start pt-[21.33px]">
        {loading ? (
          /*
           * Скелетон имени — та же строка `title-xl` с `trim-cap` (невидимый неразрывный пробел):
           * высота — cap-height того же шрифта, чипы ниже встают туда же, что у загруженной
           * карточки (и на системах без `text-box` — тоже). Ширина 136 — как «Kirill Kozlov»
           * на 9296 (135,33) [уточнить].
           */
          <p aria-hidden className={cx(NAME, 'w-136 rounded-pill text-transparent skeleton')}>
            {'\u00A0'}
          </p>
        ) : (
          /*
           * `title-xl` 23/900 (§12.3), имя — 1 строка + «…». `truncate` режет по padding-box,
           * а `trim-cap` сжимает строку до cap-height: `py-6 -my-6` возвращает место выносным
           * элементам («l», «й», «у»), не сдвигая раскладку. Трекинг 0,5 — подбор по ширине:
           * «Kirill Kozlov» 108,33–243,67 (135,33), у 23/900 без трекинга — 129,33 [уточнить]
           * (в §12.3 трекинга нет; так же у Chip и StatusChip).
           */
          <p className={cx(NAME, '-my-6 truncate py-6')}>{name}</p>
        )}
        {/* Чипы: «Telegram» 107–199,33, «@noobmaster_rus» с 206,33 — зазор 7; верх — 146,67. */}
        <div className="mt-12 flex min-w-0 gap-7">
          {loading ? (
            // Скелетоны чипов: h 26 и `rounded-pill`, как у Chip; ширины — «Telegram» 92,33
            // и «@noobmaster_rus» 126,33 на 9296 [уточнить].
            <>
              <Skeleton className="h-26 w-[92.33px] rounded-pill" />
              <Skeleton className="h-26 w-[126.33px] rounded-pill" />
            </>
          ) : (
            <>
              {/* Чип платформы не сжимается: при длинном нике режется «…» только он. */}
              <span className="flex shrink-0">
                <Chip variant="tg">{platformLabel}</Chip>
              </span>
              {username !== undefined && username !== null && username !== '' && (
                <Chip variant="neutral">{username}</Chip>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function ProfileAvatar({ src }: { src: CarouselPhoto | undefined }) {
  // Под фото синее свечение `shadow-glow-avatar` (подбор по профилю под и справа от фото — JSDoc
  // токена), в §12.2 его нет [уточнить].
  const box = cx(AVATAR_BOX, 'shadow-glow-avatar');
  if (!src) {
    // Фото нет — пустая заглушка `placeholder` (§12.1, «нет картинки»; решение заказчика
    // 28.09.2026): без инициалов и иконки.
    return <Skeleton variant="placeholder" className={box} />;
  }
  return (
    // Бокс 60 со скруглением и свечением — у обёртки: `<picture>` занимает её целиком.
    // Фото декоративное: имя пользователя рядом, поэтому alt пустой. Первый экран — сразу.
    <span className={cx(box, 'overflow-hidden')}>
      <PhotoImage photo={src} alt="" priority className="size-full object-cover" />
    </span>
  );
}

export interface ProfileHeadingProps extends Omit<ComponentProps<'header'>, 'children' | 'title'> {
  /** Надзаголовок (TEXTS.md): «Личный кабинет». */
  overline: ReactNode;
  /** Заголовок экрана: «Профиль». */
  title: ReactNode;
}

/**
 * Шапка экрана «Профиль» [9296], §12.5: cap надзаголовка 26 и заголовка 49, x 18.
 * Замер: «Л» 18,33–30 × 25,67–35,33 (базовая линия 35,33), «П» 19,67–38 × 49–72.
 */
export function ProfileHeading({ overline, title, className, ...props }: ProfileHeadingProps) {
  return (
    <header className={cx('flex min-w-0 flex-col', className)} {...props}>
      {/*
       * `type-overline` 13/800 (§12.3), `text-muted-2`. «Личный кабинет» 18,33–139,67 (121,33):
       * в Chrome совпало у 900 с трекингом 0,45 (все квантили в пределах 0,33 px) — это только
       * на стенде (компенсация рендера, src/styles.css).
       */}
      <p className="text-text-muted-2 type-overline trim-cap">{overline}</p>
      {/*
       * `display` 32 (§12.3): от базовой линии надзаголовка до cap «Профиль» 14 (35,33 → 49;
       * глиф «П» на iOS выше на 0,67 — 49–72 против 49–71,33 в Chrome, отступ делит разницу).
       * Отступ считается до cap (`trim-cap` у обоих). `type-display` 32/800 (§12.3): ширина
       * «Профиль» 148,67 — в Chrome у 900 148,33 (+0,13 трекинга — 149), это только на стенде
       * (компенсация рендера, src/styles.css).
       */}
      <h1 className="mt-[14px] text-text-strong type-display trim-cap">{title}</h1>
    </header>
  );
}
