// Окружение шторки «Категории» на 9315 и 9445 — для историй CategoryPickerSheet Default9315,
// Selected9445 и экрана Screens/Suppliers Filter9315, Filter9445. Только для историй: в пакет не
// экспортируется.
//
// Слои 9315 (§5.1 [уточнить], PLAN §19 п. 39): подложка затемняет экран только над шторкой, а под
// шторкой список поставщиков не затемнён — сквозь полупрозрачную шторку (BottomSheet) он читается:
// перепад 7–8 уровней, текст строк в зазорах сетки, аватары и сердца. У нас подложка лежит и под
// шторкой (единое поведение 9303/9320). Чтобы сверить шторку в окружении 9315, история рисует
// это окружение, не трогая шторку: копию списка — порталом в body между подложкой (`z-backdrop`
// 50) и шторкой (`z-sheet` 60), обрезанную по контуру шторки (верх 201,33 — предел 72dvh, r-32).
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { FilterCard } from '../cards/FilterCard.tsx';
import { SupplierList, SupplierRow } from '../cards/SupplierList.tsx';
import { FILTER_9446, SUPPLIERS_9446, SUPPLIERS_TEXTS } from '../screens/suppliers/story-data.tsx';

/** Верх шторки на 9315: предел высоты 72 % вьюпорта 719 (BottomSheet). */
const SHEET_TOP = 201.33;

/** Копия списка 9314 под шторкой: не затемнена, как на 9315. `children` — строки SupplierRow. */
export function SheetUnderlay9315({ children }: { children: ReactNode }) {
  return createPortal(
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[55] overflow-hidden rounded-t-32 bg-page"
      style={{ top: SHEET_TOP }}
    >
      {/* Список 9314 — с 200,67 кадра, то есть на 0,66 выше верха шторки. */}
      <SupplierList className="absolute left-10 w-370" style={{ top: 200.67 - SHEET_TOP }}>
        {children}
      </SupplierList>
    </div>,
    document.body,
  );
}

/**
 * Маска 1-й строки имени сквозь шторку: «К Б 2А-34 Женская» (222,33–234,33) — перепад на эталоне
 * 6–7 уровней, у нас 8, на пороге Собеля (30): граница есть только в кадре (2-я строка «одежда
 * ISMAT» с перепадом 7–8 совпадает). Под маской — и ручка (220,67–225,67): она сверяется на 9303
 * и 9320.
 */
export const FIRST_NAME_THROUGH_SHEET_9315 = {
  x: 106,
  y: 220,
  width: 178,
  height: 17,
  reason:
    'Текст списка сквозь шторку — 1-я строка имени «К Б 2А-34 Женская» (222,33–234,33): ' +
    'перепад на эталоне 6–7 уровней, у нас 8 — на пороге Собеля (30), граница есть только ' +
    'в кадре (2-я строка «одежда ISMAT» с перепадом 7–8 совпадает). Под маской — и ручка ' +
    '(220,67–225,67): она сверяется на 9303 и 9320',
};

/**
 * Экран «Поставщики» с фильтром в координатах кадра — 9446 без отскока прокрутки: карточка
 * «3 выбрано» с чипами 72,67–272, список с 284,67 (ISMAT в избранном).
 */
export function Filtered9445() {
  return (
    <>
      <FilterCard {...FILTER_9446} className="absolute top-[72.67px] left-10 w-370" />
      <SupplierList className="absolute top-[284.67px] left-10 w-370">
        {SUPPLIERS_9446.map(({ id, favorite, ...row }) => (
          <SupplierRow
            key={id}
            {...row}
            favorite={favorite}
            favoriteLabel={SUPPLIERS_TEXTS.favoriteLabel}
          />
        ))}
      </SupplierList>
    </>
  );
}

/**
 * Окружение шторки с выбором [9445] — то же, что у 9315: под шторкой экран не затемнён и
 * просвечивает сквозь неё. Выбор применяется сразу, и экран под шторкой — уже с фильтром
 * (Filtered9445); копия обрезана по контуру шторки.
 */
export function SheetUnderlay9445() {
  return createPortal(
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 bottom-0 z-[55] overflow-hidden rounded-t-32 bg-page"
      style={{ top: SHEET_TOP }}
    >
      <div className="absolute inset-x-0" style={{ top: -SHEET_TOP }}>
        <Filtered9445 />
      </div>
    </div>,
    document.body,
  );
}
