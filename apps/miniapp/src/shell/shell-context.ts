import { createContext, use } from 'react';
import type { Tab } from '../navigation/tabs.ts';

/** Действия каркаса для экранов (shell/AppShell.tsx). */
export interface ShellContextValue {
  /**
   * Открыть таб так же, как его открывает нав-бар: там, где его оставили (§5.1). Например, кнопка
   * избранного в синем хедере главной [9294].
   */
  selectTab: (tab: Tab) => void;
  /**
   * Кнопка «назад» на экране стека: к предыдущему экрану этого же таба — прыжком по истории
   * через записи других табов (прокрутка и экран прежние). Предыдущего экрана нет (открыли по
   * ссылке) — к родителю с заменой записи (`parentPath`).
   */
  back: () => void;
  /**
   * Шторка оплаты поверх текущего экрана (§5.1, решение 11): `?sheet=payment` к адресу экрана
   * заменой записи — шторка — состояние экрана, не шаг истории. Так её открывают закрытые разделы
   * без доступа: плитка «Поставщики», ответ 402 (правило paywall 5).
   */
  openPaywall: () => void;
}

const ShellContext = createContext<ShellContextValue | null>(null);

export const ShellProvider = ShellContext.Provider;

export function useShell(): ShellContextValue {
  const shell = use(ShellContext);
  if (!shell) {
    throw new Error('Экран рендерится вне каркаса (shell/AppShell.tsx)');
  }
  return shell;
}
