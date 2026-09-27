import { List, Show, ShowButton, useTable } from '@refinedev/antd';
import { type CrudFilter, type HttpError, useShow } from '@refinedev/core';
import type { AdminAuditEntry, AdminUser } from '@tema/contracts';
import { Col, Descriptions, Form, Input, Row, Space, Table, Tag, Typography } from 'antd';
import { StagePlaceholder } from '../components/StagePlaceholder.tsx';
import { ACCESS_STATE_COLOR, ACCESS_STATE_LABEL, formatDateTime } from '../lib/labels.ts';
import { AUDIT_FILTER_MAX_LENGTH, SEARCH_MAX_LENGTH } from '../lib/limits.ts';

// Пользователи (§11): поиск по Telegram id или username, статус доступа — только чтение.
// Платежи и согласия — этап 5; ручные действия (продлить, вернуть платёж) — там же.
// Журнал действий админки (§11, аудит) — только чтение. Оба раздела — только роль admin.

function userName(user: AdminUser): string {
  const name = [user.first_name, user.last_name].filter(Boolean).join(' ');
  return name || '—';
}

function AccessTag({ user }: { user: AdminUser }) {
  return (
    <Tag color={ACCESS_STATE_COLOR[user.access_state]}>{ACCESS_STATE_LABEL[user.access_state]}</Tag>
  );
}

export function UserList() {
  const { tableProps, searchFormProps } = useTable<AdminUser, HttpError, { q?: string }>({
    sorters: { initial: [{ field: 'created_at', order: 'desc' }] },
    onSearch: (values): CrudFilter[] => [
      { field: 'q', operator: 'eq', value: values.q?.trim().replace(/^@/, '') || undefined },
    ],
  });

  return (
    <List>
      <Form {...searchFormProps} layout="inline" style={{ marginBottom: 16 }}>
        <Form.Item name="q">
          <Input.Search
            allowClear
            placeholder="Telegram id или @username"
            maxLength={SEARCH_MAX_LENGTH}
            style={{ width: 320 }}
            onSearch={() => searchFormProps.form?.submit()}
          />
        </Form.Item>
      </Form>
      <Table {...tableProps} rowKey="id" scroll={{ x: 1000 }}>
        <Table.Column<AdminUser> title="Telegram id" dataIndex="external_id" width={140} />
        <Table.Column<AdminUser>
          title="Пользователь"
          render={(_, user) => (
            <Space direction="vertical" size={0}>
              <Typography.Text>{userName(user)}</Typography.Text>
              {user.username ? (
                <Typography.Text type="secondary">@{user.username}</Typography.Text>
              ) : null}
            </Space>
          )}
        />
        <Table.Column<AdminUser>
          title="Доступ"
          dataIndex="access_state"
          width={170}
          render={(_, user) => <AccessTag user={user} />}
        />
        <Table.Column<AdminUser>
          title="Доступ до"
          dataIndex="access_until"
          width={170}
          render={(value: string | null) => formatDateTime(value)}
        />
        <Table.Column<AdminUser>
          title="Был в приложении"
          dataIndex="last_seen_at"
          width={170}
          sorter
          render={(value: string) => formatDateTime(value)}
        />
        <Table.Column<AdminUser>
          title="Появился"
          dataIndex="created_at"
          width={170}
          sorter
          render={(value: string) => formatDateTime(value)}
        />
        <Table.Column<AdminUser>
          title=""
          width={60}
          render={(_, user) => <ShowButton hideText size="small" recordItemId={user.id} />}
        />
      </Table>
    </List>
  );
}

export function UserShow() {
  const { query } = useShow<AdminUser>();
  const user = query.data?.data;

  return (
    <Show isLoading={query.isLoading} canEdit={false} canDelete={false}>
      {user ? (
        <Row gutter={[24, 24]}>
          <Col xs={24} xl={12}>
            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="Telegram id">{user.external_id}</Descriptions.Item>
              <Descriptions.Item label="Username">
                {user.username ? `@${user.username}` : '—'}
              </Descriptions.Item>
              <Descriptions.Item label="Имя">{userName(user)}</Descriptions.Item>
              <Descriptions.Item label="Доступ">
                <AccessTag user={user} />
              </Descriptions.Item>
              <Descriptions.Item label="Доступ до">
                {formatDateTime(user.access_until)}
              </Descriptions.Item>
              <Descriptions.Item label="Триал">
                {user.trial_started_at
                  ? `${formatDateTime(user.trial_started_at)} — ${formatDateTime(user.trial_ends_at)}`
                  : 'не начинался'}
              </Descriptions.Item>
              <Descriptions.Item label="Валюта">{user.currency}</Descriptions.Item>
              <Descriptions.Item label="Email для чеков">{user.email ?? '—'}</Descriptions.Item>
              <Descriptions.Item label="Запустил бота">
                {formatDateTime(user.bot_started_at)}
              </Descriptions.Item>
              <Descriptions.Item label="Заблокировал бота">
                {formatDateTime(user.bot_blocked_at)}
              </Descriptions.Item>
              <Descriptions.Item label="Появился">
                {formatDateTime(user.created_at)}
              </Descriptions.Item>
              <Descriptions.Item label="Был в приложении">
                {formatDateTime(user.last_seen_at)}
              </Descriptions.Item>
            </Descriptions>
          </Col>
          <Col xs={24} xl={12}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <StagePlaceholder title="Платежи" stage={5} />
              <StagePlaceholder title="Согласия" stage={5} />
            </Space>
          </Col>
        </Row>
      ) : null}
    </Show>
  );
}

interface AuditSearch {
  entity?: string;
  entity_id?: string;
}

export function AuditList() {
  const { tableProps, searchFormProps } = useTable<AdminAuditEntry, HttpError, AuditSearch>({
    sorters: { initial: [{ field: 'created_at', order: 'desc' }] },
    onSearch: (values): CrudFilter[] => [
      { field: 'entity', operator: 'eq', value: values.entity?.trim() || undefined },
      { field: 'entity_id', operator: 'eq', value: values.entity_id?.trim() || undefined },
    ],
  });

  return (
    <List>
      <Form {...searchFormProps} layout="inline" style={{ marginBottom: 16, rowGap: 8 }}>
        <Form.Item name="entity">
          <Input
            allowClear
            placeholder="Сущность (products, suppliers…)"
            maxLength={AUDIT_FILTER_MAX_LENGTH}
            style={{ width: 260 }}
          />
        </Form.Item>
        <Form.Item name="entity_id">
          <Input.Search
            allowClear
            placeholder="id записи"
            maxLength={AUDIT_FILTER_MAX_LENGTH}
            style={{ width: 320 }}
            onSearch={() => searchFormProps.form?.submit()}
          />
        </Form.Item>
      </Form>
      <Table
        {...tableProps}
        rowKey="id"
        scroll={{ x: 900 }}
        expandable={{
          rowExpandable: (entry) => entry.diff !== null && entry.diff !== undefined,
          expandedRowRender: (entry) => (
            <pre style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
              {JSON.stringify(entry.diff, null, 2)}
            </pre>
          ),
        }}
      >
        <Table.Column<AdminAuditEntry>
          title="Когда"
          dataIndex="created_at"
          width={170}
          sorter
          render={(value: string) => formatDateTime(value)}
        />
        <Table.Column<AdminAuditEntry>
          title="Кто"
          render={(_, entry) =>
            entry.actor?.email ?? <Typography.Text type="secondary">система</Typography.Text>
          }
        />
        <Table.Column<AdminAuditEntry> title="Действие" dataIndex="action" />
        <Table.Column<AdminAuditEntry> title="Сущность" dataIndex="entity" />
        <Table.Column<AdminAuditEntry>
          title="id записи"
          dataIndex="entity_id"
          render={(value: string | null) =>
            value ? <Typography.Text code>{value}</Typography.Text> : '—'
          }
        />
        <Table.Column<AdminAuditEntry> title="IP" dataIndex="ip" width={140} />
      </Table>
    </List>
  );
}
