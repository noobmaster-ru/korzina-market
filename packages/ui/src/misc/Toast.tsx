// Toast (PLAN §5.1 «Шкала z-index»: toast 70; §12.7): короткое уведомление над нав-баром —
// валюта не сохранилась («Профиль»), автопродление не отключилось («Настройки»), исход нажатия
// в шторке оплаты. Скриншота нет [уточнить]: тёмная плашка на токенах пилюли «ВАЖНО!» [9294] —
// фон `important-bg`, текст белый. Портал в body, слой `z-toast` выше шторок; скрывается сам
// через `duration`. Скринридер объявляет его вежливо (`status`).
import { type ComponentProps, type ReactNode, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { cx } from '../lib/cx.ts';

export interface ToastProps extends Omit<ComponentProps<'div'>, 'children'> {
  /** Показан ли. */
  open: boolean;
  /** Текст уведомления: «Не удалось сохранить валюту. Попробуйте ещё раз.» */
  children: ReactNode;
  /** Через сколько мс уведомление просит скрыть себя (`onDismiss`); 0 — не скрывается само. */
  duration?: number;
  onDismiss?: () => void;
  /** Контейнер портала; по умолчанию body. */
  container?: HTMLElement | null;
}

/** 5 с — успеть прочитать строку [уточнить]. */
const DEFAULT_DURATION_MS = 5000;

export function Toast({
  open,
  children,
  duration = DEFAULT_DURATION_MS,
  onDismiss,
  container,
  className,
  ...props
}: ToastProps) {
  const latestDismiss = useRef(onDismiss);
  useLayoutEffect(() => {
    latestDismiss.current = onDismiss;
  });
  useEffect(() => {
    if (!open || duration <= 0) return undefined;
    const timer = setTimeout(() => latestDismiss.current?.(), duration);
    return () => clearTimeout(timer);
  }, [open, duration]);

  if (!open) return null;
  return createPortal(
    <div
      role="status"
      className={cx(
        // Над нав-баром: его верх — 16 + 74 от низа вьюпорта (§12.5 BottomNav), зазор 12. Поля
        // 10 — как у карточек (10–380).
        'fixed inset-x-10 bottom-[102px] z-toast',
        'rounded-20 bg-important-bg px-16 py-10 shadow-card',
        // Появление — подъём и проявление (системная кривая, §12.7 Motion); reduced motion —
        // без анимации.
        'transition-[opacity,translate] duration-200 ease-standard',
        'starting:translate-y-8 starting:opacity-0 motion-reduce:transition-none',
        className,
      )}
      {...props}
    >
      <p className="type-body text-surface">{children}</p>
    </div>,
    container ?? document.body,
  );
}
