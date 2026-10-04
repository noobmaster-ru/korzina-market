// «Настройки» [9305, 9440 — оплачено, автопродление включено; 9444 — после отмены; 9327 — нет
// доступа] (PLAN §2.2, §8.1 «Экран «Настройки» по состояниям», §12.5 «Настройки»; этапы 5.6, 6.2):
// ScreenHeader C (круг 42 и «Настройки» по центру) → SubscriptionCard → NoteCard. Шаблон
// презентационный: состояние подписки (чип, цена или заголовок-состояние, строки, низ карточки)
// и тексты (TEXTS.md) — пропсами, их собирает приложение из `GET /v1/billing`. Остальные
// состояния (триал, `past_due`, Stars) — те же части по таблице §8.1 [ждём скрин]. Иконки
// строк — здесь: у приложения нет lucide-react. BottomNav — в корневом лэйауте.
import { CalendarDays, Clock, type LucideIcon, RefreshCw } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { NoteCard } from '../../cards/NoteCard.tsx';
import { InfoRow, SubscriptionCard } from '../../cards/SubscriptionCard.tsx';
import { SecondaryButton } from '../../controls/SecondaryButton.tsx';
import { cx } from '../../lib/cx.ts';
import { EmptyState } from '../../misc/EmptyState.tsx';
import { InfoPlaque } from '../../misc/InfoPlaque.tsx';
import { Skeleton } from '../../misc/Skeleton.tsx';
import { StateDesc, StateTitle } from '../../misc/StateText.tsx';
import { StatusChip, type StatusChipVariant } from '../../misc/StatusChip.tsx';
import { ScreenHeader } from '../../navigation/ScreenHeader.tsx';
import { hasStateText } from '../_layout/ProductResults.tsx';
import { TabScreen, type TabScreenProps } from '../_layout/TabScreen.tsx';

/** Иконка строки [9305, 9327]: даты — календарь, «Осталось» — часы, списания — стрелки. */
export type SettingsRowIcon = 'calendar' | 'clock' | 'renew';

const ROW_ICONS = {
  calendar: CalendarDays,
  clock: Clock,
  renew: RefreshCw,
} as const satisfies Record<SettingsRowIcon, LucideIcon>;

export interface SettingsRow {
  readonly icon: SettingsRowIcon;
  /** «Доступ активен до», «Осталось», «Автопродление», «Следующее списание»… */
  readonly label: ReactNode;
  /** Значение справа; нет — скелетон (загрузка). */
  readonly value?: ReactNode;
}

/** Карточка подписки — состояние из `GET /v1/billing` (§8.1). Нет значения — скелетон. */
export interface SettingsSubscription {
  /** «Подписка {BRAND}». */
  readonly caption: ReactNode;
  /** Чип: «Оплачен» (success) [9305], «Неактивен» (neutral) [9327]; нет — скелетон. */
  readonly status?: { readonly text: ReactNode; readonly variant: StatusChipVariant };
  /** Цена «499 ₽» и период «/мес» [9305]. Ни цены, ни заголовка — скелетон цены. */
  readonly price?: ReactNode;
  readonly period?: ReactNode;
  /** Крупное состояние на месте цены, без периода: «Доступ активен» [9444]. */
  readonly headline?: ReactNode;
  /** Заголовок-состояние вместо цены: «Нет активного доступа» [9327]. */
  readonly title?: ReactNode;
  /** Абзац под заголовком-состоянием [9327]. */
  readonly description?: ReactNode;
  readonly rows: readonly SettingsRow[];
  /** Низ карточки — кнопка «Отменить подписку» [9305]… */
  readonly action?: {
    readonly label: ReactNode;
    readonly onClick?: () => void;
    readonly disabled?: boolean;
  };
  /** …или неактивная плашка «Автопродление выключено…» [9327]. */
  readonly plaque?: ReactNode;
}

export interface SettingsScreenProps extends Omit<TabScreenProps, 'children' | 'title'> {
  /** Заголовок (h1): «Настройки». */
  title: ReactNode;
  /** Подпись кнопки «назад» для скринридера: «Назад». */
  backLabel: string;
  onBack?: ComponentProps<'button'>['onClick'];
  /** Подписка; не задана вместе с `stateText` — карточки нет. */
  subscription?: SettingsSubscription;
  /** Идёт загрузка: карточка со скелетонами помечена `aria-busy`. */
  busy?: boolean;
  /**
   * Текст вместо карточки: статус не загрузился. Скриншота нет — заглушка приложения (TEXTS.md)
   * на высоте пустого «Избранного» [9295] [уточнить].
   */
  stateText?: ReactNode;
  /** NoteCard под карточкой [9305, 9327]: «Отмена отключает будущие автоматические списания…». */
  note: ReactNode;
}

function Card({ subscription, busy }: { subscription: SettingsSubscription; busy: boolean }) {
  const { status, price, period, headline, title, description, rows, action, plaque } =
    subscription;
  const pricePending = price === undefined && headline === undefined && title === undefined;
  return (
    <SubscriptionCard
      aria-busy={busy || undefined}
      caption={subscription.caption}
      status={
        status === undefined ? (
          <Skeleton className="h-29 w-73 rounded-pill" />
        ) : (
          <StatusChip variant={status.variant}>{status.text}</StatusChip>
        )
      }
      price={
        pricePending ? (
          <Skeleton className="inline-block h-22 w-79 rounded-12 align-baseline" />
        ) : (
          (headline ?? price)
        )
      }
      period={pricePending || headline !== undefined ? undefined : period}
      title={title === undefined ? undefined : <StateTitle>{title}</StateTitle>}
      description={description === undefined ? undefined : <StateDesc>{description}</StateDesc>}
      footer={
        action !== undefined ? (
          <div className="flex flex-col gap-12">
            <SecondaryButton onClick={action.onClick} disabled={action.disabled}>
              {action.label}
            </SecondaryButton>
            {plaque !== undefined && <InfoPlaque>{plaque}</InfoPlaque>}
          </div>
        ) : plaque !== undefined ? (
          <InfoPlaque>{plaque}</InfoPlaque>
        ) : undefined
      }
    >
      {rows.map((row, index) => (
        <InfoRow
          // Строки карточки — фиксированный список состояния, место и есть ключ.
          // biome-ignore lint/suspicious/noArrayIndexKey: см. выше
          key={index}
          icon={ROW_ICONS[row.icon]}
          label={row.label}
          value={row.value ?? <Skeleton className="ml-auto h-10 w-117 rounded-pill" />}
        />
      ))}
    </SubscriptionCard>
  );
}

export function SettingsScreen({
  title,
  backLabel,
  onBack,
  subscription,
  busy = false,
  stateText,
  note,
  ...props
}: SettingsScreenProps) {
  return (
    <TabScreen
      {...props}
      // Низ страницы — как у товара и FAQ: ещё 53,67 к 106 у TabScreen. Иначе 9444 (прокрутка
      // 10) не прокрутить: NoteCard кончается на 593,67, с 106 страница короче кадра [уточнить].
      contentClassName={cx('pb-[53.67px]', props.contentClassName)}
    >
      {/* Шапка C: круг 42 в (16; 20), «Настройки» по центру (§12.5 «Настройки»). */}
      <ScreenHeader
        variant="C"
        title={title}
        backLabel={backLabel}
        onBack={onBack}
        className="mt-20"
      />
      {hasStateText(stateText) ? (
        // С 236 (cap ≈240), как у пустого «Избранного» [9295]: 174 под шапкой (20 + 42).
        <EmptyState className="mt-[174px] px-16">{stateText}</EmptyState>
      ) : (
        subscription !== undefined && (
          <div className="flex min-w-0 flex-col px-16">
            {/* Карточка 16–374 с 84: 22 под шапкой (§12.5). */}
            <div className="mt-22 min-w-0">
              <Card subscription={subscription} busy={busy} />
            </div>
            {/* NoteCard 18–372 (ширина 354, уже карточки на 2 с каждой стороны), через 14
                после карточки: 9305 — 460 → 474, 9327 — 531 → 545 (§12.5). */}
            <NoteCard className="mx-2 mt-14">{note}</NoteCard>
          </div>
        )
      )}
    </TabScreen>
  );
}
