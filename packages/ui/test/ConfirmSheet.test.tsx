import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmSheet } from '../src/sheets/ConfirmSheet.tsx';
import { SuccessSheet } from '../src/sheets/SuccessSheet.tsx';

afterEach(cleanup);

const props = {
  open: true,
  title: '⚠️ Уверены, что хотите уйти?',
  description: 'Отменяя подписку, вы возвращаетесь к рознице.',
  keepLabel: '👉 ОСТАВИТЬ ДОСТУП',
  confirmLabel: 'Всё равно отменить',
};

describe('ConfirmSheet [9441]', () => {
  it('вопрос, описание и два действия — наружу; зелёная — «оставить», серая — подтвердить', () => {
    const onKeep = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmSheet {...props} onKeep={onKeep} onConfirm={onConfirm} />);
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain('Уверены, что хотите уйти?');
    expect(dialog.textContent).toContain('Отменяя подписку');
    const keep = screen.getByRole('button', { name: '👉 ОСТАВИТЬ ДОСТУП' });
    expect(keep.getAttribute('data-variant')).toBe('success');
    fireEvent.click(keep);
    fireEvent.click(screen.getByRole('button', { name: 'Всё равно отменить' }));
    expect(onKeep).toHaveBeenCalledOnce();
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('идёт запрос — кнопки недоступны, подтверждение занято', () => {
    render(<ConfirmSheet {...props} pending />);
    const confirm = screen.getByRole('button', { name: 'Всё равно отменить' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    expect(confirm.getAttribute('aria-busy')).toBe('true');
    expect(
      (screen.getByRole('button', { name: '👉 ОСТАВИТЬ ДОСТУП' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe('SuccessSheet [9443]', () => {
  it('заголовок, абзац и «Готово» наружу; знак — декоративный', () => {
    const onDone = vi.fn();
    render(
      <SuccessSheet
        open
        title="Автопродление отключено"
        description="Новых списаний не будет."
        doneLabel="Готово"
        onDone={onDone}
      />,
    );
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('heading', { name: 'Автопродление отключено' })).toBeTruthy();
    expect(dialog.textContent).toContain('Новых списаний не будет.');
    expect(dialog.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Готово' }));
    expect(onDone).toHaveBeenCalledOnce();
  });
});
