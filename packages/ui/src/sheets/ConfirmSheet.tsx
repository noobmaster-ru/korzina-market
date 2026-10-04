// ConfirmSheet (PLAN §8.3 «Отключение автопродления», §12.7): шторка перед отменой подписки —
// «Отменить подписку» в «Настройках» [9305, 9440] открывает «⚠️ Уверены, что хотите уйти?»
// [9441]. Зелёная кнопка оставляет всё как есть и закрывает шторку, серая — подтверждает отмену.
// Шаг удержания конкурента со своей ценой [9442] не делаем (решение заказчика 30.09.2026).
// Тексты — пропсами (TEXTS.md «Настройки»). Итог отмены — SuccessSheet [9443].
import type { ReactNode } from 'react';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { SecondaryButton } from '../controls/SecondaryButton.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

export interface ConfirmSheetProps
  extends Omit<
    BottomSheetProps,
    'children' | 'subtitle' | 'subtitleVariant' | 'titleVariant' | 'align' | 'leading'
  > {
  /** Заголовок-вопрос: «⚠️ Уверены, что хотите уйти?» */
  title: ReactNode;
  /** Что человек теряет, если продолжит. */
  description: ReactNode;
  /** Зелёная кнопка — передумать: «👉 ОСТАВИТЬ ДОСТУП». */
  keepLabel: ReactNode;
  /** Серая кнопка — подтвердить: «Всё равно отменить». */
  confirmLabel: ReactNode;
  onKeep?: () => void;
  onConfirm?: () => void;
  /** Идёт запрос: кнопки недоступны, подтверждение — `aria-busy`. */
  pending?: boolean;
  /** Явное согласие перед возобновлением автопродления (PLAN §19 п. 65). */
  consent?: ReactNode;
  confirmDisabled?: boolean;
  /** При включении главная зелёная кнопка подтверждает действие, а не отменяет его. */
  primaryAction?: 'keep' | 'confirm';
}

export function ConfirmSheet({
  description,
  keepLabel,
  confirmLabel,
  onKeep,
  onConfirm,
  pending = false,
  consent,
  confirmDisabled = false,
  primaryAction = 'keep',
  ...props
}: ConfirmSheetProps) {
  return (
    <BottomSheet {...props} titleVariant="confirm" aria-busy={pending || undefined}>
      {/* Низ: 63,33 до края вьюпорта (9441: низ серой кнопки 655,33), как у сортировки [9320]. */}
      <div className="flex min-w-0 flex-col pb-[63.33px]">
        {/* Абзац [9441]: cap 426,67 — через 24,33 после базовой линии заголовка (402,33); пять
            строк по 22, последняя базовая линия 525,33. `confirm-text` 15/700 `sheet-text`. */}
        <p className="mt-[24.33px] type-confirm-text text-sheet-text trim-cap">{description}</p>
        {consent !== undefined && <div className="mt-16">{consent}</div>}
        {/* Зелёная 19–371 × 551,33–603,33 — через 26 после абзаца. Слой выше серой кнопки: её
            свечение лежит поверх верха серой (9441: #CDDFDE у верха, #E7EDF3 у низа). */}
        <PrimaryButton
          variant="success"
          className="relative z-[1] mt-26 w-full"
          onClick={primaryAction === 'confirm' ? onConfirm : onKeep}
          disabled={pending || (primaryAction === 'confirm' && confirmDisabled)}
          aria-busy={primaryAction === 'confirm' && pending ? true : undefined}
        >
          {primaryAction === 'confirm' ? confirmLabel : keepLabel}
        </PrimaryButton>
        {/* Серая 611,33–655,33 — через 8 после зелёной. */}
        <SecondaryButton
          variant="confirm"
          className="mt-8 w-full"
          onClick={primaryAction === 'confirm' ? onKeep : onConfirm}
          disabled={pending || (primaryAction === 'keep' && confirmDisabled)}
          aria-busy={primaryAction === 'keep' && pending ? true : undefined}
        >
          {primaryAction === 'confirm' ? keepLabel : confirmLabel}
        </SecondaryButton>
      </div>
    </BottomSheet>
  );
}
