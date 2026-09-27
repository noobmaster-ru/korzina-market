import { act, type ReactNode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FaqBlocksEditor } from '../src/components/FaqBlocksEditor.tsx';
import { useOptimisticOrder } from '../src/components/SortableList.tsx';
import type { FaqBlock } from '../src/lib/faq-blocks.ts';

// Рендер без @testing-library: react-dom/client + act в happy-dom.

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;
let container: HTMLElement | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = undefined;
  container = undefined;
});

function render(node: ReactNode): HTMLElement {
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root?.render(node));
  return container;
}

function button(host: HTMLElement, text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll('button')].find(
    (element) =>
      element.textContent?.trim() === text || element.getAttribute('aria-label') === text,
  );
  if (!found) {
    throw new Error(`нет кнопки «${text}»`);
  }
  return found;
}

/** N-я кнопка с aria-label (с 0). */
function nth(host: HTMLElement, label: string, index: number): HTMLButtonElement {
  const found = host.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`)[index];
  if (!found) {
    throw new Error(`нет кнопки «${label}» №${index}`);
  }
  return found;
}

function click(element: HTMLElement) {
  act(() => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
}

/** Ввод в управляемое поле React: сеттер прототипа + событие input. */
function type(element: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const prototype = Object.getPrototypeOf(element) as object;
  const setter = Object.getOwnPropertyDescriptor(prototype, 'value')?.set;
  act(() => {
    setter?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function textareas(host: HTMLElement): HTMLTextAreaElement[] {
  return [...host.querySelectorAll('textarea')];
}

describe('FaqBlocksEditor', () => {
  it('абзацы и списки: добавление, ввод, удаление — onChange получает блоки', () => {
    const onChange = vi.fn<(value: FaqBlock[]) => void>();
    const host = render(<FaqBlocksEditor value={[]} onChange={onChange} />);

    click(button(host, 'Абзац'));
    expect(onChange).toHaveBeenLastCalledWith([{ type: 'paragraph', text: '' }]);

    type(textareas(host)[0] as HTMLTextAreaElement, 'Оплата картой или звёздами');
    expect(onChange).toHaveBeenLastCalledWith([
      { type: 'paragraph', text: 'Оплата картой или звёздами' },
    ]);

    click(button(host, 'Список'));
    type(textareas(host)[1] as HTMLTextAreaElement, 'Картой');
    click(button(host, 'Пункт'));
    type(textareas(host)[2] as HTMLTextAreaElement, 'Звёздами');
    expect(onChange).toHaveBeenLastCalledWith([
      { type: 'paragraph', text: 'Оплата картой или звёздами' },
      { type: 'bullets', items: ['Картой', 'Звёздами'] },
    ]);

    // Второй пункт — наверх.
    click(nth(host, 'Пункт выше', 1));
    expect(onChange).toHaveBeenLastCalledWith([
      { type: 'paragraph', text: 'Оплата картой или звёздами' },
      { type: 'bullets', items: ['Звёздами', 'Картой'] },
    ]);

    // Блок списка — выше абзаца, затем абзац удаляется.
    click(nth(host, 'Выше', 1));
    expect(onChange.mock.lastCall?.[0].map((block) => block.type)).toEqual([
      'bullets',
      'paragraph',
    ]);
    click(nth(host, 'Удалить блок', 1));
    expect(onChange).toHaveBeenLastCalledWith([{ type: 'bullets', items: ['Звёздами', 'Картой'] }]);
  });

  it('значение, пришедшее из формы (загрузка записи), заменяет черновик', () => {
    function Harness() {
      const [value, setValue] = useState<FaqBlock[]>([]);
      return (
        <>
          <button
            type="button"
            onClick={() => setValue([{ type: 'paragraph', text: 'С сервера' }])}
          >
            загрузить
          </button>
          <FaqBlocksEditor value={value} onChange={setValue} />
        </>
      );
    }
    const host = render(<Harness />);
    expect(textareas(host)).toHaveLength(0);
    click(button(host, 'загрузить'));
    expect(textareas(host).map((element) => element.value)).toEqual(['С сервера']);
    // Своё же значение редактор не пересобирает: поле остаётся тем же элементом (фокус не теряется).
    const before = textareas(host)[0];
    type(before as HTMLTextAreaElement, 'С сервера, правка');
    expect(textareas(host)[0]).toBe(before);
    expect(before?.value).toBe('С сервера, правка');
  });
});

describe('useOptimisticOrder', () => {
  type Item = { id: string };
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };

  function Harness(props: {
    items: readonly Item[];
    save: (next: Item[]) => Promise<unknown>;
    onReady: (reorder: (next: Item[]) => void) => void;
  }) {
    const order = useOptimisticOrder(props.items, props.save);
    props.onReady(order.reorder);
    return (
      <output>{`${order.items.map((item) => item.id).join(',')}${order.saving ? ' …' : ''}`}</output>
    );
  }

  it('новый порядок виден сразу, пока идёт сохранение; ответ сервера его заменяет', async () => {
    let resolveSave: () => void = () => {};
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    let reorder: (next: Item[]) => void = () => {};
    const items = [a, b, c];
    const host = render(
      <Harness
        items={items}
        save={save}
        onReady={(fn) => {
          reorder = fn;
        }}
      />,
    );
    expect(host.textContent).toBe('a,b,c');

    act(() => reorder([c, a, b]));
    expect(host.textContent).toBe('c,a,b …');
    expect(save).toHaveBeenCalledWith([c, a, b]);

    await act(async () => resolveSave());
    expect(host.textContent).toBe('c,a,b');

    // Перечитали список с сервера — показываем его.
    act(() =>
      root?.render(
        <Harness
          items={[c, a, b]}
          save={save}
          onReady={(fn) => {
            reorder = fn;
          }}
        />,
      ),
    );
    expect(host.textContent).toBe('c,a,b');
  });

  it('ошибка сохранения — возврат к порядку сервера', async () => {
    let rejectSave: (error: Error) => void = () => {};
    const save = vi.fn(
      () =>
        new Promise<void>((_, reject) => {
          rejectSave = reject;
        }),
    );
    let reorder: (next: Item[]) => void = () => {};
    const host = render(
      <Harness
        items={[a, b, c]}
        save={save}
        onReady={(fn) => {
          reorder = fn;
        }}
      />,
    );
    act(() => reorder([b, a, c]));
    expect(host.textContent).toBe('b,a,c …');
    await act(async () => rejectSave(new Error('409')));
    expect(host.textContent).toBe('a,b,c');
  });
});
