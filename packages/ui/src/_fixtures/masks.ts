// Общие маски историй визуальной сверки. Только для историй: в пакет не экспортируется.
import { photoMasks } from '../../visual/fixtures-manifest/product.ts';
import type { VisualParams } from '../../visual/harness/shared.ts';

type Masks = NonNullable<VisualParams['masks']>;

/** Координата на сетке device px (1/3 CSS px). */
const grid = (v: number) => Math.round(v * 3) / 3;

/**
 * Причина масок «сквозь круг» ♡ на фото: подложка FavoriteButton photo/glass полупрозрачная
 * (книзу α ≈0,56), и на эталоне сквозь неё видно фото — листья, ткань, края предметов. В фикстуре
 * диск круга эталона стёрт (гладкая заливка по соседям), поэтому этих границ в кадре нет.
 */
export const HEART_SEE_THROUGH =
  'Фото сквозь полупрозрачную подложку круга: в фикстуре диск круга эталона стёрт (гладкая ' +
  'заливка). Глиф и его место сверяются в историях FavoriteButton списка (9314/9316/9322) и 9321';

/**
 * Маски «сквозь круг» для незалитого ♡ на фото: внутренность круга с левым верхним углом (x; y)
 * и Ø `size` — квадрат и четыре «рукава» крестом; до внутреннего края рамки остаётся ≥ 2 px
 * (пояс допуска у масок), так что рамка круга, фаска снизу и фото вокруг сверяются. Глиф
 * попадает под маску: на фото его границы смешаны с границами фото сквозь подложку.
 */
export function heartSeeThroughMasks(
  x: number,
  y: number,
  size: number,
  reason = HEART_SEE_THROUGH,
): Masks {
  const c = size / 2;
  const cx = x + c;
  const cy = y + c;
  // Внутренний край рамки — на радиусе c − 1, фаска снизу — c − 2. Углы масок — не дальше
  // c − 3, «рукава» — до c − 3,67 (снизу до c − 4,5, над фаской): пояс 2 px их не задевает.
  const maxR = c - 3;
  const reach = c - 3.67;
  const reachBottom = c - 4.5;
  const sq = grid(maxR / Math.SQRT2);
  const arm = grid(Math.sqrt(maxR * maxR - reach * reach));
  const rect = (rx: number, ry: number, w: number, h: number) => ({
    x: grid(rx),
    y: grid(ry),
    width: grid(w),
    height: grid(h),
    reason,
  });
  return [
    rect(cx - sq, cy - sq, 2 * sq, 2 * sq),
    rect(cx - arm, cy - reach, 2 * arm, reach - sq),
    rect(cx - arm, cy + sq, 2 * arm, reachBottom - sq),
    rect(cx - reach, cy - arm, reach - sq, 2 * arm),
    rect(cx + sq, cy - arm, reach - sq, 2 * arm),
  ];
}

/**
 * Маски карточки карусели «Горячих» [9326] с рамкой фото с `left`: внутренность фото — фикстура
 * из этого же эталона (сама с собой совпадает и растворяет границы оверлеев), открыты рамка
 * с углами и ♡ Ø30 в 7 от краёв рамки ± 6; внутренность ♡ — «сквозь стекло». Бейдж Hot эталона
 * (50,67×21 в 7 от края) остаётся под маской внутренности: в блоке «ТОП товары недели» его нет
 * [9451, решение заказчика 30.09.2026]. Так же закрыты фото карточек товара
 * (visual/fixtures-manifest/product.ts).
 */
export function hotCardMasks(left: number): Masks {
  const heart = { x: left + 124 - 7 - 30, y: 452.33, width: 30, height: 30, radius: 15 };
  return [
    ...photoMasks({
      ref: '9326',
      photo: { x: left, y: 445.33, width: 124, height: 151, radius: 16 },
      badges: [heart],
    }),
    ...heartSeeThroughMasks(heart.x, heart.y, heart.width),
  ];
}

/**
 * Маски карточки карусели «ТОП товары недели» [9451] с рамкой фото с `left` (фото с 156,67):
 * как `hotCardMasks`, но бейджа Hot нет — открыты рамка с углами и ♡ ± 6.
 */
export function topCardMasks(left: number): Masks {
  const heart = { x: left + 124 - 7 - 30, y: 163.67, width: 30, height: 30, radius: 15 };
  return [
    ...photoMasks({
      ref: '9451',
      photo: { x: left, y: 156.67, width: 124, height: 151, radius: 16 },
      badges: [heart],
    }),
    ...heartSeeThroughMasks(heart.x, heart.y, heart.width),
  ];
}
