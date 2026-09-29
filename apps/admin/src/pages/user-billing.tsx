import { useCustom } from '@refinedev/core';
import type {
  AdminConsent,
  AdminPayment,
  AdminRefund,
  AdminSubscription,
  AdminUserBilling,
} from '@tema/contracts';
import { Button, Card, Empty, Popconfirm, Space, Table, Tag, Typography } from 'antd';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { formatDateTime } from '../lib/labels.ts';
import { formatRub } from '../lib/money.ts';

// Оплата пользователя (PLAN §11; этап 5.2): подписки, платежи с возвратами, согласия. «Вернуть» —
// возврат остатка платежа (admin API: строка refunds, задача worker, аудит). Полный возврат
// оплаты за период откатывает подписку к началу периода и выключает автопродление (§8.3 п. 9).

const PROVIDER_LABEL = { yookassa: 'ЮKassa', stars: 'Stars' } as const;

const SUBSCRIPTION_STATUS = {
  active: { label: 'Активна', color: 'green' },
  past_due: { label: 'Списание не прошло', color: 'orange' },
  expired: { label: 'Истекла', color: 'default' },
} as const;

const PAYMENT_STATUS = {
  creating: { label: 'Создаётся', color: 'default' },
  pending: { label: 'Ждёт оплаты', color: 'blue' },
  pre_checkout: { label: 'Счёт Stars', color: 'blue' },
  succeeded: { label: 'Оплачен', color: 'green' },
  canceled: { label: 'Отменён', color: 'default' },
  duplicate: { label: 'Дубль', color: 'orange' },
  refunded: { label: 'Возвращён', color: 'purple' },
} as const;

const PAYMENT_KIND = {
  initial: 'Первая оплата',
  renewal: 'Автопродление',
  manual: 'Ручная',
} as const;

const REFUND_STATUS = { pending: 'в процессе', succeeded: 'прошёл', canceled: 'отменён' } as const;
const REFUND_REASON = {
  duplicate: 'дубль',
  admin: 'из админки',
  external: 'в кабинете ЮKassa',
} as const;

const CONSENT_TYPE = {
  offer: 'Оферта',
  autopay: 'Автоплатёж',
  pd_processing: 'Обработка ПД',
} as const;

function money(amount: number, currency: 'RUB' | 'XTR'): string {
  return currency === 'RUB' ? formatRub(amount) : `${amount} ⭐`;
}

function refundLine(refund: AdminRefund, currency: 'RUB' | 'XTR'): string {
  const who = refund.admin_email === null ? REFUND_REASON[refund.reason] : refund.admin_email;
  return `Возврат ${money(refund.amount, currency)} — ${REFUND_STATUS[refund.status]}, ${who}, ${formatDateTime(refund.created_at)}`;
}

export function UserBilling({ userId }: { userId: string }) {
  const billing = useCustom<AdminUserBilling>({
    url: adminPaths.userBilling(userId),
    method: 'get',
    errorNotification: false,
  });
  const data = billing.result.data;
  const { run, isPending } = useAdminAction();

  const refund = async (payment: AdminPayment) => {
    await run({
      method: 'post',
      url: adminPaths.paymentRefund(payment.id),
      values: {},
      successMessage: 'Возврат отправлен',
    });
    await billing.query.refetch();
  };

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card title="Подписки" size="small" loading={billing.query.isLoading}>
        {data?.subscriptions.length ? (
          <Table<AdminSubscription>
            dataSource={data.subscriptions}
            rowKey="id"
            size="small"
            pagination={false}
            scroll={{ x: 640 }}
          >
            <Table.Column<AdminSubscription>
              title="Статус"
              render={(_, row) => (
                <Space direction="vertical" size={0}>
                  <Tag color={SUBSCRIPTION_STATUS[row.status].color}>
                    {SUBSCRIPTION_STATUS[row.status].label}
                  </Tag>
                  <Typography.Text type="secondary">{PROVIDER_LABEL[row.provider]}</Typography.Text>
                </Space>
              )}
            />
            <Table.Column<AdminSubscription>
              title="Период"
              render={(_, row) =>
                `${formatDateTime(row.current_period_start)} — ${formatDateTime(row.current_period_end)}`
              }
            />
            <Table.Column<AdminSubscription>
              title="Автопродление"
              render={(_, row) =>
                row.auto_renew
                  ? `да, ${formatDateTime(row.next_charge_at ?? row.current_period_end)}`
                  : 'нет'
              }
            />
            <Table.Column<AdminSubscription>
              title="Цена и карта"
              render={(_, row) => (
                <Space direction="vertical" size={0}>
                  <span>{money(row.price_amount, row.price_currency)}</span>
                  {row.card ? (
                    <Typography.Text type="secondary">
                      {row.card.type ?? 'Карта'} {row.card.first6 ?? ''}…{row.card.last4 ?? ''}
                      {row.card.status === 'active' ? '' : ' (отказ от автосписаний)'}
                    </Typography.Text>
                  ) : null}
                </Space>
              )}
            />
          </Table>
        ) : (
          <Empty description="Подписок нет" />
        )}
      </Card>

      <Card title="Платежи" size="small" loading={billing.query.isLoading}>
        {data?.payments.length ? (
          <Table<AdminPayment>
            dataSource={data.payments}
            rowKey="id"
            size="small"
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
            scroll={{ x: 720 }}
            expandable={{
              rowExpandable: (row) => row.refunds.length > 0,
              expandedRowRender: (row) => (
                <Space direction="vertical" size={0}>
                  {row.refunds.map((item) => (
                    <Typography.Text key={item.id}>
                      {refundLine(item, row.currency)}
                    </Typography.Text>
                  ))}
                </Space>
              ),
            }}
          >
            <Table.Column<AdminPayment>
              title="Создан"
              render={(_, row) => formatDateTime(row.created_at)}
            />
            <Table.Column<AdminPayment>
              title="Платёж"
              render={(_, row) => (
                <Space direction="vertical" size={0}>
                  <span>
                    {money(row.amount, row.currency)} · {PAYMENT_KIND[row.kind]}
                  </span>
                  <Typography.Text type="secondary" copyable={row.provider_payment_id !== null}>
                    {PROVIDER_LABEL[row.provider]} {row.provider_payment_id ?? ''}
                  </Typography.Text>
                </Space>
              )}
            />
            <Table.Column<AdminPayment>
              title="Статус"
              render={(_, row) => (
                <Space direction="vertical" size={0}>
                  <Tag color={PAYMENT_STATUS[row.status].color}>
                    {PAYMENT_STATUS[row.status].label}
                  </Tag>
                  {row.cancellation_reason ? (
                    <Typography.Text type="secondary">{row.cancellation_reason}</Typography.Text>
                  ) : null}
                </Space>
              )}
            />
            <Table.Column<AdminPayment>
              title=""
              render={(_, row) =>
                row.refundable > 0 ? (
                  <Popconfirm
                    title={`Вернуть ${money(row.refundable, row.currency)}?`}
                    description="Полный возврат оплаты за период вернёт подписку к началу периода и выключит автопродление."
                    okText="Вернуть"
                    cancelText="Отмена"
                    onConfirm={() => refund(row)}
                  >
                    <Button size="small" danger loading={isPending}>
                      Вернуть
                    </Button>
                  </Popconfirm>
                ) : null
              }
            />
          </Table>
        ) : (
          <Empty description="Платежей нет" />
        )}
      </Card>

      <Card title="Согласия" size="small" loading={billing.query.isLoading}>
        {data?.consents.length ? (
          <Table<AdminConsent>
            dataSource={data.consents}
            rowKey="id"
            size="small"
            pagination={{ pageSize: 10, hideOnSinglePage: true }}
          >
            <Table.Column<AdminConsent>
              title="Согласие"
              render={(_, row) => CONSENT_TYPE[row.type]}
            />
            <Table.Column<AdminConsent>
              title="Документ"
              render={(_, row) => `${row.document.title}, версия ${row.document.version}`}
            />
            <Table.Column<AdminConsent>
              title="Когда"
              render={(_, row) =>
                `${formatDateTime(row.created_at)}, ${row.channel === 'miniapp' ? 'Mini App' : 'бот'}`
              }
            />
          </Table>
        ) : (
          <Empty description="Согласий нет" />
        )}
      </Card>
    </Space>
  );
}
