// Склейка классов Tailwind для компонентов packages/ui. Ложные значения пропускаются, чтобы
// условные классы писались в одну строку: cx('size-44', disabled && 'text-icon-muted').
// tailwind-merge нет: конфликты не разрешаются, поэтому снаружи в className передают только
// то, чего у компонента нет (отступы, позиционирование), а не замену его собственных утилит.

export type ClassValue = string | false | null | undefined;

export function cx(...classes: ClassValue[]): string {
  return classes.filter(Boolean).join(' ');
}
