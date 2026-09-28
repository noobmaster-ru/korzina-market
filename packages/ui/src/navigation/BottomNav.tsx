// BottomNav (PLAN §5.1, §12.5, §12.6, §12.7): нижний нав-бар Mini App — четыре таба: каталог,
// главная, избранное, профиль. Эталоны: 9294 (главная), 9297 (каталог), 9295/9321/9322
// (избранное, бейдж 0 и 4), 9296/9305 (профиль), 9319 (над клавиатурой).
// Бар закреплён у низа вьюпорта (`fixed`, слой `z-nav`): bottom 16 без safe-area — у конкурента
// индикатор Home лежит поверх бара (§12.5); с клавиатурой экран передаёт `bottomOffset`.
import { iconStroke, icons } from '@tema/ui-tokens';
import { Heart, House, LayoutGrid, type LucideIcon, UserRound } from 'lucide-react';
import { type ComponentProps, type CSSProperties, useId } from 'react';
import { cx } from '../lib/cx.ts';
import { Badge } from '../misc/Badge.tsx';

export type BottomNavTab = 'catalog' | 'home' | 'favorites' | 'profile';

/** Порядок и иконки табов (§12.6: `layout-grid` / `house` / `heart` / `user-round`, size 28). */
const TABS = [
  { tab: 'catalog', icon: LayoutGrid },
  { tab: 'home', icon: House },
  { tab: 'favorites', icon: Heart },
  { tab: 'profile', icon: UserRound },
] as const satisfies ReadonlyArray<{ tab: BottomNavTab; icon: LucideIcon }>;

export interface BottomNavProps extends Omit<ComponentProps<'nav'>, 'children' | 'onSelect'> {
  /** Активный таб: круг `recipe-nav-active`, иконка белая, `aria-current="page"`. */
  active: BottomNavTab;
  /**
   * Бейдж на сердце: товары + поставщики в избранном (9321: «4» = 2 + 2). Для скринридера число —
   * описание кнопки (`aria-describedby` на бейдж): «Избранное, кнопка, 4».
   */
  favoritesCount: number;
  /**
   * Подписи табов для скринридера: текста у иконок нет. [уточнить] В TEXTS.md их нет
   * (на скриншотах подписей не видно) — строки задаёт приложение.
   */
  labels: Record<BottomNavTab, string>;
  onSelect?: (tab: BottomNavTab) => void;
  /**
   * Отступ низа бара от низа вьюпорта, px. По умолчанию 16 (§12.5). С открытой клавиатурой —
   * 16 над ней [9319]: экран передаёт 16 + высоту клавиатуры (на 9319 — 16 + 336 = 352).
   */
  bottomOffset?: number;
}

/** Центр бейджа — (+12,5; −12,5) от центра таба; бокс иконки-подложки 44 → бейдж в (25; 0). */
const BADGE_SPOT = 'absolute top-0 left-25';

export function BottomNav({
  active,
  favoritesCount,
  labels,
  onSelect,
  bottomOffset = 16,
  className,
  style,
  ...props
}: BottomNavProps) {
  // Счётчик — описание кнопки «Избранное», а не часть имени: имя задаёт приложение (`labels`),
  // формат подписи с числом в TEXTS.md не задан [уточнить]. Так же у HeroFavButton.
  const badgeId = useId();
  return (
    <nav
      className={cx(
        // 372×74, бока 9 (замер 9295: 9–381 × 628,67–702,67 — низ ровно в 16 от края кадра).
        // Пилюля (скругление 37 — по краю 9295 совпадает с полукругом).
        'fixed inset-x-9 z-nav h-74 rounded-pill',
        // Фаска: рамка 1px белая (628,67–629,67) + линия снизу 700,67–701,67. Линия на баре темнее
        // `bevel-line` #EEF1F6: #E6EBF1…#E2E8F1 на 9295 — `nav-bevel-line` #E4EAF2 [уточнить];
        // переопределяем переменную только для бара.
        'bevel [--color-bevel-line:var(--color-nav-bevel-line)] shadow-nav',
        // Заливка `bg-nav` — по замеру диагональная `to bottom right` (в §12.1 `nav-bg` —
        // вертикальная, JSDoc токена, [уточнить]). Без blur: контент под баром резкий (§12.1).
        'bg-nav',
        className,
      )}
      style={{ bottom: bottomOffset, ...style } as CSSProperties}
      {...props}
    >
      {/* 4 колонки по 92,5 внутри рамки 1px (§12.5: «по 93»). Замер центров иконок: 56,5 / 148,5 /
          241,33 / 333,5 — у колонок 92,5: 56,25 / 148,75 / 241,25 / 333,75, у колонок 93 от края
          бара — 55,5 / 148,5 / 241,5 / 334,5 (крайние на 1 px мимо). [уточнить] PLAN §12.5. */}
      <ul className="grid size-full grid-cols-4">
        {TABS.map(({ tab, icon: Icon }) => {
          const current = tab === active;
          return (
            <li key={tab} className="flex items-center justify-center">
              <button
                type="button"
                aria-label={labels[tab]}
                aria-describedby={tab === 'favorites' ? badgeId : undefined}
                aria-current={current ? 'page' : undefined}
                onClick={() => onSelect?.(tab)}
                className={cx(
                  // Круг Ø44 по центру колонки (9295: 219,33–263,33 × 643,67–687,67). Активный —
                  // `recipe-nav-active` (градиент, ободки, `glow-nav`), иконка белая; неактивный —
                  // без подложки, иконка `icon-nav` #353E4C (замер точный).
                  'relative flex size-44 items-center justify-center rounded-round pressable',
                  current ? 'recipe-nav-active text-white' : 'text-icon-nav',
                )}
              >
                {/* 28 со штрихом 2 (2,33 px): на 9295 линия — ядро 2 + два AA-пикселя. */}
                <Icon aria-hidden size={icons.nav.size} strokeWidth={iconStroke.width} />
                {tab === 'favorites' && (
                  <Badge id={badgeId} variant="nav" count={favoritesCount} className={BADGE_SPOT} />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
