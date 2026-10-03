import { ThemedLayout, ThemedTitle } from '@refinedev/antd';
import { useGetIdentity } from '@refinedev/core';
import { Layout as AntdLayout, Space, Tag, Typography, theme } from 'antd';
import type { PropsWithChildren } from 'react';
import type { AdminIdentity } from '../api/auth-provider.ts';
import { ROLE_LABEL } from '../lib/labels.ts';

// Каркас админки: боковое меню ресурсов (скрывает недоступные роли, accessControlProvider),
// шапка с текущим админом. Бренд — «Корзина» (переименование 03.10.2026, §19 п. 63).

export const APP_TITLE = 'Корзина — админка';

export function AppTitle({ collapsed }: { collapsed: boolean }) {
  return <ThemedTitle collapsed={collapsed} text={APP_TITLE} icon={null} />;
}

function Header() {
  const { token } = theme.useToken();
  const { data: identity } = useGetIdentity<AdminIdentity>();
  return (
    <AntdLayout.Header
      style={{
        backgroundColor: token.colorBgElevated,
        display: 'flex',
        justifyContent: 'flex-end',
        alignItems: 'center',
        padding: '0 24px',
        height: 64,
        position: 'sticky',
        top: 0,
        zIndex: 1,
      }}
    >
      {identity ? (
        <Space>
          <Typography.Text>{identity.email}</Typography.Text>
          <Tag color={identity.role === 'admin' ? 'geekblue' : 'default'}>
            {ROLE_LABEL[identity.role]}
          </Tag>
        </Space>
      ) : null}
    </AntdLayout.Header>
  );
}

export function AppLayout({ children }: PropsWithChildren) {
  return (
    <ThemedLayout Header={Header} Title={AppTitle}>
      {children}
    </ThemedLayout>
  );
}
