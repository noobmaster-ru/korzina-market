import { TabScreen } from '@tema/ui/screens';
import { usePane } from '../shell/screen-context.tsx';

/**
 * Экран, который ещё не собран (этапы 3.2–3.7, «Настройки» — 5.6): пустой скролл-контейнер
 * таба с фоном страницы. Маршрут уже есть, чтобы работали навигация и табы (этап 3.1).
 */
export function PendingScreen() {
  const { scrollRef } = usePane();
  return <TabScreen ref={scrollRef}>{null}</TabScreen>;
}
