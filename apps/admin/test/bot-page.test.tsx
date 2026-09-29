import type { AdminBotText } from '@tema/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdminApiError } from '../src/api/http.ts';
import { BotTextCard } from '../src/pages/bot.tsx';

// Карточка текста бота (этап 4.2): сохранение правки и ошибка проверки Telegram под полем.
// Действия admin API подменены — запросы проверяет test/resources.test.ts и тесты apps/api.

const action = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('../src/api/use-admin-action.ts', () => ({
  useAdminAction: () => ({ run: action.run, isPending: false }),
}));

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;
let host: HTMLElement | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  action.run.mockReset();
});

const ITEM: AdminBotText = {
  key: 'support',
  group: 'messages',
  title: 'Ответ на кнопку «Тех поддержка»',
  format: 'html',
  max_length: 4096,
  placeholders: [{ name: 'SUPPORT', description: 'username поддержки' }],
  banner: null,
  body: 'Поддержка — {SUPPORT}',
  default_body: 'Поддержка — {SUPPORT}',
  is_default: true,
  updated_at: null,
};

function render(onChange = vi.fn()) {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<BotTextCard item={ITEM} onChange={onChange} />));
  return host;
}

function textarea(): HTMLTextAreaElement {
  const found = host?.querySelector('textarea');
  if (!found) throw new Error('нет поля текста');
  return found;
}

function saveButton(): HTMLButtonElement {
  const found = [...(host?.querySelectorAll('button') ?? [])].find(
    (button) => button.textContent?.trim() === 'Сохранить',
  );
  if (!found) throw new Error('нет кнопки «Сохранить»');
  return found;
}

function type(value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(textarea(), value);
    textarea().dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('BotTextCard', () => {
  it('без правки «Сохранить» недоступна; правка уходит PUT и перечитывает список', async () => {
    const onChange = vi.fn();
    render(onChange);
    expect(host?.textContent).toContain('{SUPPORT}');
    expect(saveButton().disabled).toBe(true);

    action.run.mockResolvedValueOnce({});
    type('Пишите — {SUPPORT}');
    expect(saveButton().disabled).toBe(false);
    await act(async () => saveButton().click());
    expect(action.run).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'put',
        url: 'bot/texts/support',
        values: { body: 'Пишите — {SUPPORT}' },
      }),
    );
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('ошибка проверки с сервера — под полем, текст модератора не теряется', async () => {
    render();
    action.run.mockRejectedValueOnce(
      new AdminApiError({
        statusCode: 400,
        code: 'bad_request',
        errors: { body: 'строка 1: <b> не закрыт' },
      }),
    );
    type('<b>Пишите — {SUPPORT}');
    await act(async () => saveButton().click());
    expect(host?.querySelector('[role="alert"]')?.textContent).toContain('строка 1: <b> не закрыт');
    expect(textarea().value).toBe('<b>Пишите — {SUPPORT}');
  });
});
