// SupplierList / SupplierRow (PLAN §12.5, §12.7): карточка-список поставщиков [9314, 9316] и тот же
// список в «Избранном» на табе «Поставщики» [9322]. Строка: аватар, имя (до 2 строк), описание
// (до 2 строк, необязательно), кнопка-сердце. Нажатие на строку открывает страницу поставщика
// (`onOpen`), сердце — отдельная кнопка.
//
// Список презентационный: виртуализация — на экране (этап 3, TanStack Virtual). Высота строки
// не постоянная: 96, но строка с описанием в 2 строки выше — 98 (9314, 9322: рамки аватаров 1-й
// и 2-й строк через 97, дальше через 96). Виртуализатору нужен замер строк (`measureElement`),
// оценка — 96.
import type { ComponentProps, ReactNode } from 'react';
import { FavoriteButton } from '../controls/FavoriteButton.tsx';
import { cx } from '../lib/cx.ts';
import type { CarouselPhoto } from '../lib/photo.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';
import { SupplierAvatar } from './SupplierAvatar.tsx';

export interface SupplierListProps extends ComponentProps<'ul'> {
  /** Строки SupplierRow. */
  children: ReactNode;
}

export function SupplierList({ className, children, ...props }: SupplierListProps) {
  return (
    <ul
      // role="list": у `ul` без маркеров (preflight Tailwind) WebKit снимает роль списка для
      // VoiceOver — в Telegram на iOS это WKWebView.
      // biome-ignore lint/a11y/noRedundantRoles: WebKit без role не объявляет список без маркеров
      role="list"
      className={cx(
        // 9314: 10–380 с 200,67 (§12.5), 9322: 10–380 × 144,33–356, r-26 (§12.4). `bevel`: рамка
        // 1 px белая (верх #FEFEFF), линия `bevel-line` снизу (9322: 354–355 #EEF2F6, рамка
        // 355–356). Фон почти белый (#FDFDFE сверху, #FBFDFD у низа) — `surface` → `surface-soft`.
        // Тень шире и темнее `shadow-card` (§12.2): под карточкой 9322 темнее фона на 20–21
        // уровень до 14 px ниже, на 10 — в 44 px, 0 — в 94 px; поля страницы сбоку (x 0–8)
        // темнее на 10–11 уровней по всей высоте (у `shadow-card` — на 3–4). Подбор по 12 точкам
        // профиля — `shadow-supplier-list`, [уточнить] PLAN §12.2.
        'flex flex-col rounded-26 bevel bg-linear-to-b from-surface to-surface-soft',
        'shadow-supplier-list',
        // Поля: аватар с x 25 (рамка), сердце до 365 — 15 от краёв карточки вместе с рамкой.
        // По вертикали: центр 1-й строки 9322 — 202 при верхе карточки 144,33 (строка 98 → верх
        // строки 153, отступ 8,67 с рамкой), низ 2-й строки 347 при низе карточки 356 (9).
        'px-14 pt-[7.67px] pb-8',
        className,
      )}
      {...props}
    >
      {children}
    </ul>
  );
}

export interface SupplierRowProps extends Omit<ComponentProps<'li'>, 'children'> {
  /** Имя поставщика (контент; эмодзи — системным шрифтом): до 2 строк + … */
  name: ReactNode;
  /** Описание: до 2 строк + …; у большинства поставщиков его нет. */
  description?: ReactNode;
  /** Аватар (пресет `supplier-thumb`): адрес или источники `<picture>`; нет — плейсхолдер `store`. */
  avatarSrc?: CarouselPhoto | null;
  /** Строка первого экрана: аватар грузится сразу и с высоким приоритетом (§5.3). */
  avatarPriority?: boolean;
  /** В избранном: сердце залито `favorite` [9322]. */
  favorite: boolean;
  /**
   * Подпись сердца для скринридера — постоянная («В избранное»): состояние передаёт
   * `aria-pressed` (FavoriteButton). [уточнить] Текста в TEXTS.md нет.
   */
  favoriteLabel: string;
  onFavoriteChange?: (favorite: boolean) => void;
  /** Нажатие на строку — страница поставщика. */
  onOpen?: () => void;
}

export function SupplierRow({
  name,
  description,
  avatarSrc,
  avatarPriority,
  favorite,
  favoriteLabel,
  onFavoriteChange,
  onOpen,
  className,
  ...props
}: SupplierRowProps) {
  const hasDescription = description !== undefined && description !== null && description !== '';
  return (
    <li
      className={cx(
        // Строка 96 (§12.5: «шаг строк 96»): аватар 70,33 с рамкой по центру. Строка с
        // описанием в 2 строки — 98: блок текста 77,5 + поля 10,33.
        'flex min-h-96 items-center py-[10.33px]',
        className,
      )}
      {...props}
    >
      <button
        type="button"
        onClick={onOpen}
        // Аватар и текст — одна цель нажатия; сердце — соседняя кнопка (кнопка в кнопке
        // недопустима).
        className="flex min-w-0 flex-1 items-center gap-[11.67px] self-stretch text-left pressable"
      >
        <SupplierAvatar src={avatarSrc} priority={avatarPriority} shape="square" />
        {/* Блок текста — по центру аватара, но без описания под именем остаётся пустое место
            8,5: cap имени в 2 строки — на 16 ниже верха рамки аватара (9314: 336,33 / 432,33;
            9316: 314,67 / 410,67), в 1 строку — на 25 (9316: VIBESHOP 35,67), то есть блок на
            4,25 выше центра. [уточнить] Похоже на пустой блок описания с отступом. */}
        <span className={cx('flex min-w-0 flex-col', !hasDescription && 'pb-[8.5px]')}>
          {/* Имя, `text-primary`, шаг строк 18: 9314 — cap 12 (222,33–234,33), базовые линии
              234,33 / 252,33. `type-supplier-name` — 17/900/18 (§12.3; кегль 17,33
              только на стенде — компенсация рендера). Глифы с x 108,33 — текст с 107 (§12.5: «текст на x 108»),
              зазор от рамки аватара 11,67. */}
          <span className="line-clamp-2 type-supplier-name text-text-primary">{name}</span>
          {hasDescription && (
            // Описание, `text-subtle` (#8A949B точно), шаг строк 17, до 2 строк (§12.3): cap 1-й
            // строки на 44 ниже cap имени (266,4 против 222,33) — между строками имени и
            // описания 7,5. `type-supplier-desc` — 14/500/17 (§12.3; кегль 14,33
            // только на стенде — компенсация рендера).
            <span className="mt-[7.5px] line-clamp-2 type-supplier-desc text-text-subtle">
              {description}
            </span>
          )}
        </span>
      </button>
      {/* Сердце Ø42 в 15 от правого края карточки (§12.5): 323–365. Правый край текста — между
          297 и 308 [9316]: «Somoniyon | Женская» (глифы до 296,67) помещается в строку, а
          «1001 мелочей. Посуда» (у нас до 308) переносится. [уточнить] Берём середину — 303,
          зазор до сердца 20. */}
      <FavoriteButton
        variant="list"
        pressed={favorite}
        aria-label={favoriteLabel}
        onClick={() => onFavoriteChange?.(!favorite)}
        className="ml-20"
      />
    </li>
  );
}

export interface SupplierRowSkeletonProps extends Omit<ComponentProps<'li'>, 'children'> {}

/**
 * Загрузка строки (§12.7 loading): скелетоны на боксах SupplierRow — аватар 70,33 (r 14, как у
 * SupplierAvatar), две строки имени от x 107 (зазор 11,67), круг 42 на месте сердца (зазор 20).
 * Высота — 96, как у строки без описания; занятость сообщает список (`aria-busy`).
 * [уточнить] Вид загрузки на скриншотах не виден: длина и толщина строк (14, 70 % и 45 %) — по
 * cap-height имени (12) и шагу строк 18.
 */
export function SupplierRowSkeleton({ className, ...props }: SupplierRowSkeletonProps) {
  return (
    <li aria-hidden className={cx('flex min-h-96 items-center py-[10.33px]', className)} {...props}>
      <span className="flex min-w-0 flex-1 items-center gap-[11.67px]">
        <Skeleton className="size-[70.33px] rounded-supplier-avatar" />
        <span className="flex min-w-0 flex-1 flex-col gap-8 pb-[8.5px]">
          <Skeleton className="h-14 w-[70%] rounded-pill" />
          <Skeleton className="h-14 w-[45%] rounded-pill" />
        </span>
      </span>
      <Skeleton shape="circle" className="ml-20 size-42" />
    </li>
  );
}
