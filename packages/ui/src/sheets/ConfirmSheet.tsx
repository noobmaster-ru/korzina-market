// ConfirmSheet (PLAN §8.3 «Отключение автопродления», §12.7): шторка подтверждения действия —
// «Отменить подписку» в «Настройках» [9305] (решение заказчика 29.09.2026: с подтверждением,
// включить обратно можно только новой оплатой). Скриншота нет [уточнить]: собрана из готовых
// частей — BottomSheet [9303, 9320], абзац StateDesc [9327] и полоса кнопок внизу, как у шторки
// «Категории» (SecondaryButton + PrimaryButton `sheet`, решение заказчика 28.09.2026). Тексты —
// пропсами (заглушки приложения, TEXTS.md).
import type { ReactNode } from 'react';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { SecondaryButton } from '../controls/SecondaryButton.tsx';
import { StateDesc } from '../misc/StateText.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

export interface ConfirmSheetProps
  extends Omit<BottomSheetProps, 'children' | 'footer' | 'subtitle' | 'subtitleVariant'> {
  /** Заголовок-вопрос: «Отключить автопродление?» */
  title: ReactNode;
  /** Что будет после подтверждения. */
  description: ReactNode;
  /** Подтвердить: «Отключить». */
  confirmLabel: ReactNode;
  /** Передумать: «Оставить». */
  cancelLabel: ReactNode;
  onConfirm?: () => void;
  onCancel?: () => void;
  /** Идёт запрос: кнопки недоступны, подтверждение — `aria-busy`. */
  pending?: boolean;
}

export function ConfirmSheet({
  description,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
  pending = false,
  ...props
}: ConfirmSheetProps) {
  return (
    <BottomSheet
      {...props}
      aria-busy={pending || undefined}
      footer={
        // Как у «Категорий» [уточнить]: две колонки, зазор 9, поля 18 внутри рамки, высота 48,
        // снизу 16; разделителя нет — содержимое короткое и не прокручивается под кнопки.
        <div className="grid shrink-0 grid-cols-2 gap-9 px-18 pt-12 pb-16">
          <SecondaryButton variant="sheet" className="w-full" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </SecondaryButton>
          <PrimaryButton
            variant="sheet"
            className="w-full"
            onClick={onConfirm}
            disabled={pending}
            aria-busy={pending || undefined}
          >
            {confirmLabel}
          </PrimaryButton>
        </div>
      }
    >
      {/* Абзац — как на 9327 (StateDesc), до кнопок — 16 [уточнить]. */}
      <StateDesc className="pb-16">{description}</StateDesc>
    </BottomSheet>
  );
}
