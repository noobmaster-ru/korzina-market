import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaywallSheet, type PaywallSheetProps } from '../src/sheets/PaywallSheet.tsx';

afterEach(cleanup);

const FORM: NonNullable<PaywallSheetProps['checkoutForm']> = {
  emailLabel: 'Email для чека',
  emailPlaceholder: 'Email',
  offer: { text: 'Принимаю', linkText: 'оферту', href: 'https://x.test/offer' },
  privacy: { text: 'Согласен на', linkText: 'обработку ПД', href: 'https://x.test/privacy' },
};

function renderSheet(props: Partial<PaywallSheetProps> = {}) {
  return render(
    <PaywallSheet
      defaultOpen
      title="Подписка {BRAND}"
      price="499 ₽"
      period="/мес"
      methods={{ card: true, stars: true }}
      cardLabel="Оплата РФ картой"
      starsLabel="299 ⭐"
      note="Автопродление"
      {...props}
    />,
  );
}

describe('PaywallSheet', () => {
  it('диалог с заголовком, ценой, кнопками способов оплаты и заметкой', async () => {
    renderSheet();
    const dialog = await screen.findByRole('dialog', { name: 'Подписка {BRAND}' });
    expect(dialog.textContent).toContain('499 ₽/мес');
    expect(screen.getByRole('button', { name: 'Оплата РФ картой' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '299 ⭐' })).toBeTruthy();
    expect(screen.getByText('Автопродление')).toBeTruthy();
    // Без checkoutForm формы нет.
    expect(screen.queryByRole('textbox')).toBeNull();
  });

  it('без формы: кнопки вызывают onPay(card | stars)', async () => {
    const onPay = vi.fn();
    renderSheet({ onPay });
    fireEvent.click(await screen.findByRole('button', { name: 'Оплата РФ картой' }));
    fireEvent.click(screen.getByRole('button', { name: '299 ⭐' }));
    expect(onPay.mock.calls).toEqual([['card'], ['stars']]);
  });

  it('флаги §8.2: выключенный способ не показывается', async () => {
    renderSheet({ methods: { card: false, stars: true }, checkoutForm: FORM });
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: 'Оплата РФ картой' })).toBeNull();
    // Форма нужна только для карты.
    expect(screen.queryByRole('textbox')).toBeNull();
    cleanup();
    renderSheet({ methods: { card: true, stars: false } });
    await screen.findByRole('dialog');
    expect(screen.queryByRole('button', { name: '299 ⭐' })).toBeNull();
  });

  it('форма: галочки не отмечены, пока нет обеих — оплата картой недоступна; отправка → onCheckoutSubmit', async () => {
    const onPay = vi.fn();
    const onCheckoutSubmit = vi.fn();
    renderSheet({ checkoutForm: FORM, onPay, onCheckoutSubmit });
    const email = await screen.findByRole('textbox', { name: 'Email для чека' });
    const offer = screen.getByRole('checkbox', { name: 'Принимаю оферту' }) as HTMLInputElement;
    const privacy = screen.getByRole('checkbox', {
      name: 'Согласен на обработку ПД',
    }) as HTMLInputElement;
    const card = screen.getByRole('button', { name: 'Оплата РФ картой' }) as HTMLButtonElement;
    expect(offer.checked).toBe(false);
    expect(privacy.checked).toBe(false);
    expect(card.type).toBe('submit');
    expect(card.disabled).toBe(true);

    fireEvent.change(email, { target: { value: ' ivan@example.com ' } });
    fireEvent.click(offer);
    expect(card.disabled).toBe(true);
    fireEvent.click(privacy);
    expect(card.disabled).toBe(false);

    fireEvent.submit(email.closest('form') as HTMLFormElement);
    expect(onCheckoutSubmit).toHaveBeenCalledWith({
      email: 'ivan@example.com',
      offerAccepted: true,
      privacyAccepted: true,
    });
    expect(onPay).not.toHaveBeenCalled();
    // Кнопка карты связана с формой атрибутом form.
    expect(card.getAttribute('form')).toBe(email.closest('form')?.id);
  });

  it('ошибка email: поле aria-invalid с текстом ошибки', async () => {
    renderSheet({
      checkoutForm: { ...FORM, defaultEmail: 'ivan@', emailError: 'Проверьте email' },
    });
    const email = (await screen.findByRole('textbox', {
      name: 'Email для чека',
    })) as HTMLInputElement;
    expect(email.value).toBe('ivan@');
    expect(email.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Проверьте email')).toBeTruthy();
  });

  it('отправка: кнопка способа — aria-busy, все кнопки и форма недоступны', async () => {
    renderSheet({ checkoutForm: FORM, pending: 'stars' });
    const stars = (await screen.findByRole('button', { name: '299 ⭐' })) as HTMLButtonElement;
    expect(stars.disabled).toBe(true);
    expect(stars.getAttribute('aria-busy')).toBe('true');
    expect(
      (screen.getByRole('button', { name: 'Оплата РФ картой' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect((screen.getByRole('textbox') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByRole('dialog').getAttribute('aria-busy')).toBe('true');
  });

  it('ссылки согласий: onOpenLink вместо перехода', async () => {
    const onOpenLink = vi.fn();
    renderSheet({ checkoutForm: FORM, onOpenLink });
    const link = await screen.findByRole('link', { name: 'оферту' });
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(onOpenLink).toHaveBeenCalledWith('https://x.test/offer');
    // Что тап по ссылке не ставит галочку, happy-dom не проверить (активацию label он делает и
    // для ссылки внутри) — в браузере ссылка — интерактивное содержимое label (HTML, «label»).
  });
});
