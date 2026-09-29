import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmSheet } from '../src/sheets/ConfirmSheet.tsx';

afterEach(cleanup);

const props = {
  open: true,
  title: 'Отключить автопродление?',
  description: 'Следующего списания не будет.',
  confirmLabel: 'Отключить',
  cancelLabel: 'Оставить',
};

describe('ConfirmSheet', () => {
  it('вопрос, описание и два действия — наружу', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(<ConfirmSheet {...props} onConfirm={onConfirm} onCancel={onCancel} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Отключить автопродление?');
    expect(dialog.textContent).toContain('Следующего списания не будет.');
    fireEvent.click(screen.getByRole('button', { name: 'Отключить' }));
    fireEvent.click(screen.getByRole('button', { name: 'Оставить' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('идёт запрос — кнопки недоступны, подтверждение занято', () => {
    render(<ConfirmSheet {...props} pending />);
    const confirm = screen.getByRole('button', { name: 'Отключить' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    expect((screen.getByRole('button', { name: 'Оставить' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
  });
});
