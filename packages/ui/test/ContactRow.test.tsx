// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContactRow, SupplierContactsSheet } from '../src/sheets/ContactRow.tsx';

afterEach(cleanup);

describe('ContactRow', () => {
  it('кнопка: имя из типа и значения, иконка message-circle 28 скрыта', () => {
    render(<ContactRow contactType="telegram" label="telegram" value="https://t.me/saladin113" />);
    const row = screen.getByRole('button', { name: /telegram.*https:\/\/t\.me\/saladin113/ });
    expect(row.getAttribute('type')).toBe('button');
    expect(row.dataset.contactType).toBe('telegram');
    const svg = row.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('width')).toBe(String(icons.contactRow.size));
  });

  it('нажатие — onOpenContact(type, value); onClick вызывается раньше и может отменить', () => {
    const onOpenContact = vi.fn();
    const { rerender } = render(
      <ContactRow
        contactType="telegram"
        label="telegram"
        value="https://t.me/saladin113"
        onOpenContact={onOpenContact}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onOpenContact).toHaveBeenCalledWith('telegram', 'https://t.me/saladin113');

    onOpenContact.mockClear();
    rerender(
      <ContactRow
        contactType="telegram"
        label="telegram"
        value="https://t.me/saladin113"
        onOpenContact={onOpenContact}
        onClick={(event) => event.preventDefault()}
      />,
    );
    fireEvent.click(screen.getByRole('button'));
    expect(onOpenContact).not.toHaveBeenCalled();
  });

  it('disabled: нажатие не открывает контакт, текст приглушён `icon-muted`', () => {
    const onOpenContact = vi.fn();
    render(
      <ContactRow
        contactType="telegram"
        label="telegram"
        value="https://t.me/saladin113"
        onOpenContact={onOpenContact}
        disabled
      />,
    );
    const row = screen.getByRole('button') as HTMLButtonElement;
    expect(row.disabled).toBe(true);
    fireEvent.click(row);
    expect(onOpenContact).not.toHaveBeenCalled();
    expect(screen.getByText('telegram').className).toContain('group-disabled:text-icon-muted');
  });

  it('ref и className пробрасываются', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <ContactRow contactType="telegram" label="telegram" value="v" ref={ref} className="mt-10" />,
    );
    expect(ref.current).toBe(screen.getByRole('button'));
    expect(ref.current?.className).toContain('mt-10');
  });
});

describe('SupplierContactsSheet', () => {
  it('шторка «Контакты поставщика»: подзаголовок — имя поставщика, строки контактов', async () => {
    const onOpenContact = vi.fn();
    render(
      <SupplierContactsSheet
        defaultOpen
        title="Контакты поставщика"
        supplierName="Женская и мужская одежда"
        contacts={[{ type: 'telegram', label: 'telegram', value: 'https://t.me/saladin113' }]}
        onOpenContact={onOpenContact}
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Контакты поставщика' });
    expect(within(dialog).getByText('Женская и мужская одежда')).toBeTruthy();
    expect(within(dialog).getByRole('list').getAttribute('role')).toBe('list');
    const rows = within(dialog).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    fireEvent.click(within(dialog).getByRole('button', { name: /telegram/ }));
    expect(onOpenContact).toHaveBeenCalledWith('telegram', 'https://t.me/saladin113');
  });
});

describe('SupplierContactsSheet: состояния', () => {
  it('контакт не из Telegram — та же строка с типом в подписи [ждём скрин]', async () => {
    const onOpenContact = vi.fn();
    render(
      <SupplierContactsSheet
        defaultOpen
        title="Контакты поставщика"
        supplierName="Поставщик"
        contacts={[{ type: 'website', label: 'website', value: 'https://shop.example.ru' }]}
        onOpenContact={onOpenContact}
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Контакты поставщика' });
    fireEvent.click(within(dialog).getByRole('button', { name: /website/ }));
    expect(onOpenContact).toHaveBeenCalledWith('website', 'https://shop.example.ru');
  });

  it('текст состояния — вместо списка', async () => {
    render(
      <SupplierContactsSheet
        defaultOpen
        title="Контакты поставщика"
        supplierName="Поставщик"
        contacts={[]}
        stateText="Не удалось загрузить."
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Контакты поставщика' });
    expect(within(dialog).getByText('Не удалось загрузить.')).toBeTruthy();
    expect(within(dialog).queryByRole('list')).toBeNull();
  });
});
