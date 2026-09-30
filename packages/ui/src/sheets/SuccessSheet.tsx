// SuccessSheet (PLAN §8.3 «Отключение автопродления», §12.7): итог действия — «Автопродление
// отключено» после подтверждения отмены [9443]. По центру: круг с галочкой, заголовок, абзац и
// зелёная «Готово» — она закрывает шторку. Экран под шторкой уже показывает новое состояние
// («Доступ активен», 9444). Тексты — пропсами (TEXTS.md «Настройки»).
import { iconStroke, icons } from '@tema/ui-tokens';
import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { PrimaryButton } from '../controls/PrimaryButton.tsx';
import { BottomSheet, type BottomSheetProps } from './BottomSheet.tsx';

export interface SuccessSheetProps
  extends Omit<
    BottomSheetProps,
    'children' | 'footer' | 'subtitle' | 'subtitleVariant' | 'titleVariant' | 'align' | 'leading'
  > {
  /** «Автопродление отключено». */
  title: ReactNode;
  /** «Доступ к {BRAND} сохранится до 26 октября 2026. Новых списаний не будет.» */
  description: ReactNode;
  /** «Готово». */
  doneLabel: ReactNode;
  onDone?: () => void;
}

const CHECK = icons.successCheck;

export function SuccessSheet({ description, doneLabel, onDone, ...props }: SuccessSheetProps) {
  return (
    <BottomSheet
      {...props}
      titleVariant="confirm"
      align="center"
      leading={
        // Круг 62 [9443: 164–226 × 397,33–459,33], заливка #E0F3ED — `success-bg` чипа
        // «Оплачен» (±2). Галочка по центру (охват 183,67–207,33 × 419,67–437).
        <span className="flex size-62 items-center justify-center rounded-round bg-success-bg">
          <Check
            aria-hidden
            size={CHECK.size}
            strokeWidth={CHECK.strokeWidth ?? iconStroke.width}
            className="text-success"
          />
        </span>
      }
    >
      {/* Низ: 63,33 до края вьюпорта (9443: низ «Готово» 655,33). */}
      <div className="flex min-w-0 flex-col pb-[63.33px]">
        {/* Абзац по центру: cap 548,33 — через 20 после базовой линии заголовка (528,33), две
            строки по 20. `confirm-note` 14,5/700 `sheet-note`. */}
        <p className="mt-20 type-confirm-note text-sheet-note trim-cap">{description}</p>
        {/* «Готово» 19–371 × 603,33–655,33 — через 25 после абзаца (базовая линия 578,33). */}
        <PrimaryButton variant="success" className="mt-25 w-full" onClick={onDone}>
          {doneLabel}
        </PrimaryButton>
      </div>
    </BottomSheet>
  );
}
