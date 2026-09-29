import { lazy, Suspense, useState } from 'react';
import { preloadSheets } from '../ui/sheets.tsx';
import type { TabEntry } from './tab-state.ts';

// Шторка оплаты (PLAN §6.2 «Шторка оплаты», решение 11; этапы 3.8, 5.5): одна на приложение,
// поверх любого экрана по `?sheet=payment` — кнопка «Оформить подписку» [9326] и ответ 402
// закрытых разделов (контакты, поставщики, ассортимент). Каркас держит только признак «шторку
// открывали»: сама шторка и оплата (./PaywallContent.tsx) — отдельный чанк, он грузится с первым
// открытием или заранее (`preloadPaywall`), не при старте приложения (§5.3).

const loadContent = () => import('./PaywallContent.tsx');
const PaywallContent = lazy(loadContent);

/**
 * Загрузить шторку оплаты заранее — на экранах без доступа, где есть «Оформить подписку» или
 * закрытые разделы: к нажатию она откроется без ожидания.
 */
export function preloadPaywall(): void {
  preloadSheets();
  void loadContent();
}

export function Paywall({ entry }: { entry: TabEntry | undefined }) {
  const open = entry?.search.sheet === 'payment';
  const [requested, setRequested] = useState(false);
  if (open && !requested) setRequested(true);
  if (!requested) return null;
  return (
    <Suspense fallback={null}>
      <PaywallContent entry={entry} open={open} />
    </Suspense>
  );
}
