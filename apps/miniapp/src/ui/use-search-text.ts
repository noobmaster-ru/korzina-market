import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/** Поиск идёт по мере ввода с задержкой (§6.2: debounce ≈300 мс) [гипотеза по 9319]. */
export const SEARCH_DEBOUNCE_MS = 300;

export interface SearchText {
  /** Текст поля — печатается сразу. */
  text: string;
  setText: (text: string) => void;
  /** Отправить текст в параметр сейчас, без задержки (кнопка «Найти» клавиатуры). */
  flush: () => void;
}

/**
 * Поле поиска, связанное с search-параметром экрана (`?q=`, §5.1: поиск на месте): текст
 * печатается сразу, в параметр уходит с задержкой. Параметр поменялся не из поля (переход
 * «назад») — поле его догоняет. Пустое поле — параметра нет.
 */
export function useSearchText(
  value: string | undefined,
  commit: (value: string | undefined) => void,
): SearchText {
  const [text, setText] = useState(value ?? '');
  const committed = useRef(value);
  const latestCommit = useRef(commit);
  useLayoutEffect(() => {
    latestCommit.current = commit;
  });

  useEffect(() => {
    if (value !== committed.current) {
      committed.current = value;
      setText(value ?? '');
    }
  }, [value]);

  const send = (next: string) => {
    const param = next === '' ? undefined : next;
    if (param === committed.current) return;
    committed.current = param;
    latestCommit.current(param);
  };

  // `send` читает только ref'ы — в зависимостях достаточно текста.
  useEffect(() => {
    const timer = setTimeout(() => send(text), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  return { text, setText, flush: () => send(text) };
}
