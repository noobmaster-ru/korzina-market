// Истории SubscriptionCard + InfoRow: «Настройки» с доступом [9305] и без доступа [9327] — со
// сверкой; без кнопки, загрузка — без тега `visual`. Тексты, цена «590 ₽» и бренд — как на
// скриншотах (REF_BRAND); в приложении — {BRAND} и {PRICE} из TEXTS.md.
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CalendarDays, Clock, RefreshCw } from 'lucide-react';
import type { VisualParams } from '../../visual/harness/shared.ts';
import { REF_BRAND } from '../_fixtures/reference.ts';
import { SecondaryButton } from '../controls/SecondaryButton.tsx';
import { InfoPlaque } from '../misc/InfoPlaque.tsx';
import { Skeleton } from '../misc/Skeleton.tsx';
import { StateDesc, StateTitle } from '../misc/StateText.tsx';
import { StatusChip } from '../misc/StatusChip.tsx';
import { InfoRow, SubscriptionCard } from './SubscriptionCard.tsx';

const meta = {
  title: 'Cards/SubscriptionCard',
  component: SubscriptionCard,
  args: {
    caption: `Подписка ${REF_BRAND}`,
    status: <StatusChip variant="success">Оплачен</StatusChip>,
    price: '590 ₽',
    period: '/мес',
    children: null,
  },
  argTypes: {
    status: { control: false },
    children: { control: false },
    footer: { control: false },
  },
} satisfies Meta<typeof SubscriptionCard>;

export default meta;
type Story = StoryObj<typeof meta>;

const PLACE = { x: 16, y: 84, width: 358 };

const PAID_ROWS = (
  <>
    <InfoRow icon={CalendarDays} label="Доступ активен до" value="26 октября 2026" />
    <InfoRow icon={Clock} label="Осталось" value="29 дней" />
    <InfoRow icon={RefreshCw} label="Автопродление" value="Включено" />
    <InfoRow icon={RefreshCw} label="Следующее списание" value="26 октября 2026, 590 ₽" />
  </>
);

/**
 * Есть доступ [9305]: карточка 16–374 × 84–460. Область — карточка с тенью до 471 (с 474 —
 * NoteCard). Чип и кнопка — StatusChip и SecondaryButton (сверены отдельно).
 *
 * Остаток (p95 1,00): глифы на iOS жирнее, «/мес» на эталоне шире на 1,3; на боковых белых
 * рамках (x 16 и 373) края «только в кадре» — перепад белое → заливка (Δ10–12) у порога
 * Собеля. Цвет: заливка ±1–2; тень и фон вокруг на эталоне темнее на ≈7 (фон страницы
 * эталона темнее, чем неподвижный `gradient-page` кадра).
 */
export const Paid9305: Story = {
  name: 'Есть доступ (9305)',
  tags: ['visual'],
  args: {
    children: PAID_ROWS,
    footer: <SecondaryButton>Отменить подписку</SecondaryButton>,
  },
  parameters: {
    visual: {
      ref: '9305',
      place: PLACE,
      region: { x: 10, y: 78, width: 370, height: 393 },
    } satisfies VisualParams,
  },
};

/**
 * Нет доступа [9327]: карточка 16–374 × 84–531 (h 447, §12.5). Заголовок-состояние
 * переносится из-за чипа, абзац между разделителями, плашка вместо кнопки. Область — карточка
 * с тенью до 542 (с 545 — NoteCard).
 *
 * Остаток (p95 0,67): как у 9305 — жирнее глифы и края боковых белых рамок «только в кадре».
 * Переносы строк совпали (зазор подписи и значения 15 — см. InfoRow).
 */
export const NoAccess9327: Story = {
  name: 'Нет доступа (9327)',
  tags: ['visual'],
  args: {
    status: <StatusChip variant="neutral">Неактивен</StatusChip>,
    price: undefined,
    period: undefined,
    title: <StateTitle>Нет активного доступа</StateTitle>,
    description: (
      <StateDesc>
        Текущий доступ к каталогу неактивен. Это не скрывает управление будущими автоматическими
        списаниями.
      </StateDesc>
    ),
    children: (
      <>
        <InfoRow icon={CalendarDays} label="Оплаченный период до" value="Нет активного периода" />
        <InfoRow icon={RefreshCw} label="Автопродление" value="Выключено" />
        <InfoRow icon={RefreshCw} label="Следующее списание" value="Не запланировано" />
      </>
    ),
    footer: <InfoPlaque>Автопродление выключено. Текущий доступ не изменится.</InfoPlaque>,
  },
  parameters: {
    visual: {
      ref: '9327',
      place: PLACE,
      region: { x: 10, y: 78, width: 370, height: 464 },
    } satisfies VisualParams,
  },
};

/** [уточнить] Без низа карточки (скриншота нет): строки заканчиваются, дальше поле 19. */
export const WithoutFooter: Story = {
  name: 'Без кнопки',
  args: { children: PAID_ROWS },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};

/**
 * [уточнить] Загрузка (§12.7 loading, скриншота нет): скелетоны на месте цены и значений,
 * геометрия — как у 9305 (цена ≈79×22, значения ≈117×10).
 */
export const Loading: Story = {
  name: 'Загрузка',
  args: {
    status: <Skeleton className="h-29 w-73 rounded-pill" />,
    price: <Skeleton className="inline-block h-22 w-79 rounded-12 align-baseline" />,
    period: undefined,
    children: (
      <>
        <InfoRow
          icon={CalendarDays}
          label="Доступ активен до"
          value={<Skeleton className="ml-auto h-10 w-117 rounded-pill" />}
        />
        <InfoRow
          icon={Clock}
          label="Осталось"
          value={<Skeleton className="ml-auto h-10 w-55 rounded-pill" />}
        />
      </>
    ),
    footer: <SecondaryButton disabled>Отменить подписку</SecondaryButton>,
  },
  parameters: { visual: { place: PLACE } satisfies VisualParams },
};
