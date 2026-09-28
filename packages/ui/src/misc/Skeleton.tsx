// Skeleton (PLAN §12.1, §12.7): заготовка на месте содержимого. Два варианта из §12.1
// `skeleton` / `placeholder` (#DCE1E8): loading — скелетон загрузки с шиммером, placeholder —
// статичная заглушка «нет картинки» (фото товара или аватар без файла). Скриншотов нет:
// [уточнить] вид по видео-референсу (§12.7 Motion).
//
// Размер и скругление задаёт место (`className="h-219 w-180 rounded-16"` — фото карточки):
// своего размера и радиуса у прямоугольника нет, у `circle` радиус 50%.
import type { ComponentProps } from 'react';
import { cx } from '../lib/cx.ts';

/** loading — идёт загрузка (шиммер); placeholder — картинки нет (статично). */
export type SkeletonVariant = 'loading' | 'placeholder';

/** rect — прямоугольник (скругление — снаружи); circle — круг (аватар, кнопка). */
export type SkeletonShape = 'rect' | 'circle';

export interface SkeletonProps extends Omit<ComponentProps<'div'>, 'children'> {
  variant?: SkeletonVariant;
  shape?: SkeletonShape;
}

const VARIANTS = {
  // Утилита `skeleton`: фон `skeleton` + шиммер `#DCE1E8→#E6EAF0` 1500 мс; при
  // prefers-reduced-motion — статичный фон (§12.7).
  loading: 'skeleton',
  // `placeholder` — статичная заливка того же цвета, без анимации.
  placeholder: 'bg-placeholder',
} as const satisfies Record<SkeletonVariant, string>;

export function Skeleton({
  variant = 'loading',
  shape = 'rect',
  className,
  ...props
}: SkeletonProps) {
  // Скелетон загрузки — декор: занятость сообщает контейнер (`aria-busy`). Заглушка картинки
  // с подписью (`aria-label`, например название товара) — это изображение: role="img".
  const labelled = variant === 'placeholder' && props['aria-label'] !== undefined;
  return (
    <div
      data-variant={variant}
      data-shape={shape}
      {...(labelled ? { role: 'img' } : { 'aria-hidden': true })}
      className={cx(
        'shrink-0',
        VARIANTS[variant],
        shape === 'circle' && 'rounded-round',
        className,
      )}
      {...props}
    />
  );
}
