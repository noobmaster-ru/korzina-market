// Общие типы визуальной сверки (PLAN §18 п.3). Координаты — CSS px в системе обрезанного
// эталона: (0,0) — верх webview, то есть y = 376 px исходного скриншота (§12.0).

import type { RectCss } from '../harness/shared.ts';

/** Прямоугольник в CSS px — общий со стендом: определён в visual/harness/shared.ts. */
export type { RectCss };

/** Растровая картинка в device px, RGBA по 8 бит, строки без выравнивания. */
export interface RGBAImage {
  width: number;
  height: number;
  data: Uint8Array | Buffer;
}

/** Прямоугольник с объяснением, зачем он исключён или выбран. */
export type ReasonedRect = RectCss & { reason: string };

/** Запись манифеста эталонов (visual/refs.manifest.ts). */
export interface RefEntry {
  /** Номер скриншота, `'9294'`. Файл — `visual/refs/<id>.png`. */
  id: string;
  /** Экран по PLAN §2.2. */
  screen: string;
  /** Исключаются из сравнения всегда: индикатор Home, бренд и т. п. */
  masks: ReasonedRect[];
  /** Если задано — сравниваются только эти области (объединение), остальное исключено. */
  compareOnly?: ReasonedRect[];
  /** Прокрутка экрана в CSS px, при которой снят эталон (`scrollTo(0, scrollY)`). */
  scrollY?: number;
  notes?: string;
}
