// FAQ приложения [9306; раскрыты пункты по одному и прокручено — 9307–9313] (PLAN §2.2, §5.1,
// §12.5 «FAQ»; этап 3.7): ScreenHeader C (круг 42 и «FAQ» по центру) → PageSubtitle по центру →
// Accordion — несколько пунктов раскрыто сразу (§12.7). Шаблон презентационный: пункты
// (AccordionItem с ответом — абзацы и списки), тексты (TEXTS.md «FAQ приложения», «Назад»)
// и колбэки — пропсами. Какие пункты раскрыты — у приложения (`accordion`). BottomNav —
// в корневом лэйауте.
import type { ComponentProps, ReactNode } from 'react';
import { Accordion, type AccordionProps } from '../../cards/Accordion.tsx';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { PageSubtitle, ScreenHeader } from '../../navigation/ScreenHeader.tsx';
import { hasStateText } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

export interface FaqScreenProps extends Omit<TabScreenProps, 'children' | 'title'> {
  /** Заголовок (h1): «FAQ». */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера: «Назад». */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /** Подзаголовок: «Короткие ответы о каталоге, поставщиках и подписке.» */
  subtitle: ReactNode;
  /** Пункты AccordionItem; при загрузке — AccordionItemSkeleton (с `busy`). */
  children?: ReactNode;
  /** Раскрытые пункты: `value` и `onValueChange` или `defaultValue` (Base UI Accordion). */
  accordion?: Omit<AccordionProps, 'children' | 'className'>;
  /**
   * Текст вместо списка: FAQ пуст или не загрузился. Скриншотов нет — заглушки приложения
   * (TEXTS.md) на высоте пустого «Избранного» [9295] [уточнить].
   */
  stateText?: ReactNode;
  /** Идёт загрузка: вместо аккордеона — колонка скелетонов с `aria-busy`. */
  busy?: boolean;
}

/**
 * Список — с 131: 17,67 под подзаголовком (две строки по 19 с 75,33, §12.5), полем сверху —
 * у колонки карточек. Карточки 16–374 — поля экрана 16.
 */
const LIST = 'pt-[17.67px]';

export function FaqScreen({
  title,
  backLabel,
  onBack,
  subtitle,
  children,
  accordion,
  stateText,
  busy,
  contentClassName,
  ...props
}: FaqScreenProps) {
  return (
    <TabScreen
      {...props}
      // Низ страницы — как у товара: от последнего блока до низа кадра 159,67 (9302), у
      // TabScreen снизу 106 — ещё 53,67 здесь. На 9313 (прокрутка 1304) от низа последней
      // карточки (560,67) до низа кадра — 158: прокрутка не упирается в конец [уточнить].
      contentClassName={contentClassName ?? 'pb-[53.67px]'}
    >
      {/* Шапка C: круг 42 в (16; 20), «FAQ» по центру (§12.5 «Настройки»). */}
      <ScreenHeader
        variant="C"
        title={title}
        backLabel={backLabel}
        onBack={onBack}
        className="mt-20"
      />
      <div className="flex flex-col px-16">
        {/* Подзаголовок: первая строка — с 75,33 (базовые линии 90 / 109, §12.5), 13,33 под
            шапкой (20 + 42 = 62). */}
        <PageSubtitle className="mt-[13.33px]">{subtitle}</PageSubtitle>
        {hasStateText(stateText) ? (
          // С 236 (cap ≈240), как у пустого «Избранного» [9295]: 122,67 под подзаголовком.
          <EmptyState className="mt-[122.67px]">{stateText}</EmptyState>
        ) : busy ? (
          <div aria-busy className={`flex min-w-0 flex-col gap-10 ${LIST}`}>
            {children}
          </div>
        ) : (
          <Accordion {...accordion} className={LIST}>
            {children}
          </Accordion>
        )}
      </div>
    </TabScreen>
  );
}
