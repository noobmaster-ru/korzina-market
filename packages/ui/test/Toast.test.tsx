import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toast } from '../src/misc/Toast.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Toast', () => {
  it('закрыт — ничего не рисует; открыт — статус с текстом, порталом в body', () => {
    const { rerender, container } = render(<Toast open={false}>Подписка уже оформлена</Toast>);
    expect(screen.queryByRole('status')).toBeNull();
    rerender(
      <Toast open className="mt-4">
        Подписка уже оформлена
      </Toast>,
    );
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Подписка уже оформлена');
    expect(container.contains(status)).toBe(false);
    expect(status.className).toContain('z-toast');
    expect(status.className).toContain('mt-4');
  });

  it('просит скрыть себя через duration; 0 — не скрывается сам', () => {
    vi.useFakeTimers();
    const onDismiss = vi.fn();
    const { rerender } = render(
      <Toast open duration={3000} onDismiss={onDismiss}>
        Подписка уже оформлена
      </Toast>,
    );
    act(() => vi.advanceTimersByTime(2999));
    expect(onDismiss).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(onDismiss).toHaveBeenCalledOnce();

    rerender(
      <Toast open={false} duration={0} onDismiss={onDismiss}>
        Подписка уже оформлена
      </Toast>,
    );
    rerender(
      <Toast open duration={0} onDismiss={onDismiss}>
        Подписка уже оформлена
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
        Подписка уже оформлена
      </Toast>,
    );
    rerender(
      <Toast open={false} duration={1000} onDismiss={onDismiss}>
        Подписка уже оформлена
      </Toast>,
    );
    act(() => vi.advanceTimersByTime(5000));
    expect(onDismiss).not.toHaveBeenCalled();
  });
});
