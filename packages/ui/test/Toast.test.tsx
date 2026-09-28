import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toast } from '../src/misc/Toast.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Toast', () => {
  it('закрыт — ничего не рисует; открыт — статус с текстом и кнопкой, порталом в body', () => {
    const { rerender, container } = render(<Toast open={false}>Фильтр не применён</Toast>);
    expect(screen.queryByRole('status')).toBeNull();
    const onClick = vi.fn();
    rerender(
      <Toast open action={{ label: 'Применить', onClick }} className="mt-4">
        Фильтр не применён
      </Toast>,
    );
    const status = screen.getByRole('status');
    expect(status.textContent).toContain('Фильтр не применён');
    expect(container.contains(status)).toBe(false);
    expect(status.className).toContain('z-toast');
    expect(status.className).toContain('mt-4');
    fireEvent.click(screen.getByRole('button', { name: 'Применить' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('просит скрыть себя через duration; 0 — не скрывается сам', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { rerender } = render(
      <Toast open duration={3000} onDismiss={onDismiss}>
        Фильтр не применён
      </Toast>,
    );
    act(() => vi.advanceTimersByTime(2999));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledOnce();

    rerender(
      <Toast open={false} duration={0} onDismiss={onDismiss}>
        Фильтр не применён
      </Toast>,
    );
    rerender(
      <Toast open duration={0} onDismiss={onDismiss}>
        Фильтр не применён
      </Toast>,
    );
    act(() => vi.advanceTimersByTime(60_000));
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('закрыли раньше срока — таймер снимается', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { rerender } = render(
      <Toast open duration={1000} onDismiss={onDismiss}>
        Фильтр не применён
      </Toast>,
    );
    rerender(
      <Toast open={false} duration={1000} onDismiss={onDismiss}>
        Фильтр не применён
      </Toast>,
    );
    act(() => vi.advanceTimersByTime(5000));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
