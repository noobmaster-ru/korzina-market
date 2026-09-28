// Импорт по прямому пути: экспорт в src/index.ts собирает интеграция этапа 2.2.
import { icons } from '@tema/ui-tokens';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { CircleHelp, Settings } from 'lucide-react';
import { createRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SettingsList, SettingsRow } from '../src/cards/SettingsList.tsx';

afterEach(cleanup);

describe('SettingsList / SettingsRow', () => {
  it('строки — кнопки с именем из заголовка и подзаголовка; иконки скрыты', () => {
    render(
      <SettingsList>
        <SettingsRow icon={Settings} title="Настройки" subtitle="Подписка и управление доступом" />
        <SettingsRow icon={CircleHelp} title="FAQ" subtitle="Ответы на частые вопросы" />
      </SettingsList>,
    );
    const settings = screen.getByRole('button', { name: /Настройки/ });
    expect(settings.textContent).toContain('Подписка и управление доступом');
    expect(settings.getAttribute('type')).toBe('button');
    expect(screen.getAllByRole('button')).toHaveLength(2);
    const svgs = settings.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
    for (const svg of svgs) expect(svg.getAttribute('aria-hidden')).toBe('true');
  });

  it('иконка 22 в иконбоксе 42 и шеврон 20 — размеры из токенов', () => {
    render(
      <SettingsList>
        <SettingsRow icon={Settings} title="Настройки" />
      </SettingsList>,
    );
    const [icon, chevron] = screen.getByRole('button').querySelectorAll('svg');
    expect(icon?.getAttribute('width')).toBe(String(icons.iconbox.size));
    expect(icon?.parentElement?.className).toContain('size-42');
    expect(chevron?.getAttribute('width')).toBe(String(icons.chevron.size));
    expect(chevron?.getAttribute('class')).toContain('text-icon-chevron');
  });

  it('строка 72, разделитель между строками — у списка', () => {
    render(
      <SettingsList data-testid="list">
        <SettingsRow icon={Settings} title="Настройки" />
      </SettingsList>,
    );
    const list = screen.getByTestId('list');
    expect(list.className).toContain('[&>*+*]:border-t');
    expect(list.className).toContain('rounded-24');
    expect(screen.getByRole('button').className).toContain('h-72');
  });

  it('клик, disabled, ref и className пробрасываются', () => {
    const onClick = vi.fn();
    const rowRef = createRef<HTMLButtonElement>();
    const listRef = createRef<HTMLDivElement>();
    render(
      <SettingsList ref={listRef} className="mt-21" data-testid="list">
        <SettingsRow icon={Settings} title="Настройки" onClick={onClick} ref={rowRef} />
        <SettingsRow icon={CircleHelp} title="FAQ" disabled onClick={onClick} />
      </SettingsList>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Настройки' }));
    expect(onClick).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'FAQ' }));
    expect(onClick).toHaveBeenCalledOnce();
    expect(rowRef.current).toBe(screen.getByRole('button', { name: 'Настройки' }));
    expect(listRef.current).toBe(screen.getByTestId('list'));
    expect(screen.getByTestId('list').className).toContain('mt-21');
  });
});
