import type { AdminUserBilling } from '@tema/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UserBilling } from '../src/pages/user-billing.tsx';

// Оплата на карточке пользователя (этап 5.2): подписки, платежи, согласия и «Вернуть». Запросы
// admin API подменены — их проверяют тесты apps/api (test/admin/billing.test.ts).

const action = vi.hoisted(() => ({ run: vi.fn(), refetch: vi.fn(), data: undefined as unknown }));
vi.mock('../src/api/use-admin-action.ts', () => ({
  useAdminAction: () => ({ run: action.run, isPending: false }),
}));
vi.mock('@refinedev/core', () => ({
  useCustom: () => ({
    result: { data: action.data },
    query: { isLoading: false, refetch: action.refetch },
  }),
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
  action.refetch.mockReset();
});

const BILLING: AdminUserBilling = {
  subscriptions: [
    {
      id: '0192f000-0000-7000-8000-000000000001',
      provider: 'yookassa',
      status: 'active',
      auto_renew: true,
      current_period_start: '2026-09-29T12:00:00.000Z',
      current_period_end: '2026-10-29T12:00:00.000Z',
      next_charge_at: '2026-10-29T12:00:00.000Z',
      grace_until: null,
      expired_at: null,
      price_amount: 49_900,
      price_currency: 'RUB',
      period_no: 1,
      card: { first6: '555555', last4: '4477', type: 'MasterCard', status: 'active' },
      created_at: '2026-09-29T12:00:00.000Z',
    },
  ],
  payments: [
    {
      id: '0192f000-0000-7000-8000-0000000000a1',
      provider: 'yookassa',
      provider_payment_id: 'yk-1',
      kind: 'initial',
      amount: 49_900,
      currency: 'RUB',
      status: 'succeeded',
      subscription_id: '0192f000-0000-7000-8000-000000000001',
      period_start: '2026-09-29T12:00:00.000Z',
      period_end: '2026-10-29T12:00:00.000Z',
      paid_at: '2026-09-29T12:00:00.000Z',
      cancellation_reason: null,
      created_at: '2026-09-29T12:00:00.000Z',
      refunds: [],
      refundable: 49_900,
    },
    {
      id: '0192f000-0000-7000-8000-0000000000a2',
      provider: 'yookassa',
      provider_payment_id: null,
      kind: 'initial',
      amount: 49_900,
      currency: 'RUB',
      status: 'canceled',
      subscription_id: null,
      period_start: null,
      period_end: null,
      paid_at: null,
      cancellation_reason: 'expired_on_confirmation',
      created_at: '2026-09-28T12:00:00.000Z',
      refunds: [],
      refundable: 0,
    },
  ],
  consents: [
    {
      id: '0192f000-0000-7000-8000-0000000000c1',
      type: 'pd_processing',
      document: {
        type: 'pd_consent',
        version: 'draft-2026-09-29',
        title: 'Согласие на обработку ПД',
      },
      channel: 'miniapp',
      created_at: '2026-09-29T11:00:00.000Z',
    },
  ],
};

function render() {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  act(() => root?.render(<UserBilling userId="0192f000-0000-7000-8000-00000000u001" />));
  return host;
}

describe('UserBilling', () => {
  it('подписка с картой, платежи со статусами, согласия с версией документа', () => {
    action.data = BILLING;
    const text = render().textContent ?? '';
    expect(text).toContain('Активна');
    expect(text).toContain('MasterCard 555555…4477');
    expect(text).toContain('Оплачен');
    expect(text).toContain('Отменён');
    expect(text).toContain('expired_on_confirmation');
    expect(text).toContain('Обработка ПД');
    expect(text).toContain('версия draft-2026-09-29');
    // «Вернуть» — только у оплаченного с остатком.
    const buttons = [...(host?.querySelectorAll('button') ?? [])].filter(
      (button) => button.textContent === 'Вернуть',
    );
    expect(buttons).toHaveLength(1);
  });

  it('«Вернуть» после подтверждения — возврат остатка и перечитка', async () => {
    action.data = BILLING;
    action.run.mockResolvedValue({});
    render();
    const button = [...(host?.querySelectorAll('button') ?? [])].find(
      (item) => item.textContent === 'Вернуть',
    );
    await act(async () => button?.click());
    const confirm = [...document.querySelectorAll('.ant-popconfirm button')].find(
      (item) => item.textContent === 'Вернуть',
    ) as HTMLButtonElement | undefined;
    expect(confirm).toBeDefined();
    await act(async () => confirm?.click());
    expect(action.run).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'post',
        url: 'payments/0192f000-0000-7000-8000-0000000000a1/refund',
        values: {},
      }),
    );
    expect(action.refetch).toHaveBeenCalled();
  });

  it('пусто — пустые состояния', () => {
    action.data = { subscriptions: [], payments: [], consents: [] };
    const text = render().textContent ?? '';
    expect(text).toContain('Подписок нет');
    expect(text).toContain('Платежей нет');
    expect(text).toContain('Согласий нет');
  });
});
