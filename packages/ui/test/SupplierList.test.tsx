// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SupplierList, SupplierRow, SupplierRowSkeleton } from '../src/cards/SupplierList.tsx';

afterEach(cleanup);

describe('SupplierList / SupplierRow', () => {
  it('список строк: у строки кнопка «открыть» с именем и описанием и отдельное сердце', () => {
    render(
      <SupplierList aria-label="Поставщики">
        <SupplierRow
          name="К Б 2А-34 Женская одежда ISMAT"
          description="Прямой поставщик ТК Садовод КОРПУС Б 2А-34"
          avatarSrc="/a.png"
          favorite={false}
          favoriteLabel="В избранное"
        />
        <SupplierRow name="VIBESHOP" favorite favoriteLabel="В избранное" />
      </SupplierList>,
    );
    const list = screen.getByRole('list', { name: 'Поставщики' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);

    const first = rows[0] as HTMLElement;
    expect(
      within(first).getByRole('button', {
        name: /К Б 2А-34 Женская одежда ISMAT.*Прямой поставщик/,
      }),
    ).toBeTruthy();
    expect(within(first).getByRole('button', { name: 'В избранное', pressed: false })).toBeTruthy();

    const second = rows[1] as HTMLElement;
    expect(within(second).getByRole('button', { name: 'VIBESHOP' })).toBeTruthy();
    expect(within(second).getByRole('button', { name: 'В избранное', pressed: true })).toBeTruthy();
    // Без аватара — плейсхолдер.
    expect(second.querySelector('[data-state="placeholder"]')).not.toBeNull();
  });

  it('нажатие строки — onOpen, сердца — onFavoriteChange с новым значением', () => {
    const onOpen = vi.fn();
    const onFavoriteChange = vi.fn();
    render(
      <SupplierList>
        <SupplierRow
          name="MARS | Мужская одежда"
          favorite={false}
          favoriteLabel="В избранное"
          onOpen={onOpen}
          onFavoriteChange={onFavoriteChange}
        />
      </SupplierList>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'MARS | Мужская одежда' }));
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onFavoriteChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'В избранное' }));
    expect(onFavoriteChange).toHaveBeenCalledWith(true);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('без описания блок текста получает нижний отступ 8,5 (как на 9314/9316); с описанием — нет', () => {
    render(
      <SupplierList>
        <SupplierRow name="Без описания" favorite={false} favoriteLabel="В избранное" />
        <SupplierRow
          name="С описанием"
          description="Описание"
          favorite={false}
          favoriteLabel="В избранное"
        />
      </SupplierList>,
    );
    const plain = screen.getByText('Без описания').parentElement as HTMLElement;
    const withDesc = screen.getByText('С описанием').parentElement as HTMLElement;
    expect(plain.className).toContain('pb-[8.5px]');
    expect(withDesc.className).not.toContain('pb-[8.5px]');
    expect(screen.getByText('Описание').className).toContain('line-clamp-2');
  });

  it('список объявлен явно (role="list" — для VoiceOver в WebKit)', () => {
    render(
      <SupplierList>
        <SupplierRow name="VIBESHOP" favorite={false} favoriteLabel="В избранное" />
      </SupplierList>,
    );
    expect(screen.getByRole('list').getAttribute('role')).toBe('list');
  });

  it('загрузка: строка-скелетон скрыта от скринридера, кнопок нет', () => {
    const { container } = render(
      <SupplierList aria-busy>
        <SupplierRowSkeleton className="row" />
      </SupplierList>,
    );
    const row = container.querySelector('li') as HTMLElement;
    expect(row.getAttribute('aria-hidden')).toBe('true');
    expect(row.className).toContain('row');
    expect(row.className).toContain('min-h-96');
    expect(row.querySelectorAll('[data-variant="loading"]')).toHaveLength(4);
    expect(row.querySelector('[data-shape="circle"]')).not.toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('ref и className пробрасываются на список и строку', () => {
    const listRef = createRef<HTMLUListElement>();
    const rowRef = createRef<HTMLLIElement>();
    render(
      <SupplierList ref={listRef} className="mt-12">
        <SupplierRow
          ref={rowRef}
          className="row"
          name="VIBESHOP"
          favorite={false}
          favoriteLabel="В избранное"
        />
      </SupplierList>,
    );
    expect(listRef.current?.tagName).toBe('UL');
    expect(listRef.current?.className).toContain('mt-12');
    expect(rowRef.current?.tagName).toBe('LI');
    expect(rowRef.current?.className).toContain('row');
  });
});
