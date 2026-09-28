import { useEffect, useState } from 'react';

// Клавиатура и нав-бар (PLAN §5.1, скрин 9319): при открытой клавиатуре нав-бар стоит на 16 px
// над ней. Высоту считаем по фактическому вьюпорту, а не по stable-height Telegram:
// - iOS: клавиатура не сжимает layout-вьюпорт (`innerHeight` прежний), сжимается visual
//   viewport — `fixed`-бар остался бы под клавиатурой, поэтому поднимаем его на разницу;
// - Android: Telegram сжимает сам WebView — разница 0, бар и так над клавиатурой.

/** Меньше этого — не клавиатура, а дробные пиксели округления вьюпорта. */
const MIN_KEYBOARD_PX = 1;

export interface VisualViewportLike {
  height: number;
  offsetTop: number;
}

/** Сколько px низа layout-вьюпорта закрыто клавиатурой. */
export function keyboardInset(layoutHeight: number, viewport: VisualViewportLike): number {
  const inset = layoutHeight - viewport.height - viewport.offsetTop;
  return inset >= MIN_KEYBOARD_PX ? inset : 0;
}

/** Высота клавиатуры поверх Mini App, px; 0 — закрыта или не перекрывает вьюпорт. */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return undefined;
    const update = () => setInset(keyboardInset(window.innerHeight, viewport));
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}
