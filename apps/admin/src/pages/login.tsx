import { useLogin } from '@refinedev/core';
import { Button, Card, Flex, Form, Input, Typography } from 'antd';
import type { LoginParams } from '../api/auth-provider.ts';
import { APP_TITLE } from '../components/Layout.tsx';

// Вход (§11): email + пароль + TOTP (6 цифр из приложения-аутентификатора). Любая ошибка —
// одно сообщение без уточнения, что именно не так (401 `invalid_credentials`); его показывает
// уведомление useLogin (authProvider.login → error).

export function LoginPage() {
  const [form] = Form.useForm<LoginParams>();
  const { mutate: login, isPending } = useLogin<LoginParams>();

  return (
    <Flex align="center" justify="center" style={{ minHeight: '100vh', padding: 16 }}>
      <Card style={{ width: '100%', maxWidth: 400 }}>
        <Typography.Title level={4} style={{ marginTop: 0 }}>
          {APP_TITLE}
        </Typography.Title>
        <Form<LoginParams>
          form={form}
          layout="vertical"
          requiredMark={false}
          disabled={isPending}
          onFinish={(values) =>
            login(values, {
              // Код одноразовый: после неудачи поле очищаем, остальное оставляем.
              onSuccess: (result) => {
                if (!result.success) {
                  form.setFieldValue('totp', '');
                }
              },
            })
          }
        >
          <Form.Item
            name="email"
            label="Email"
            rules={[
              { required: true, message: 'Введите email' },
              { type: 'email', message: 'Неверный формат email' },
            ]}
          >
            <Input autoComplete="username" inputMode="email" autoFocus />
          </Form.Item>
          <Form.Item
            name="password"
            label="Пароль"
            rules={[{ required: true, message: 'Введите пароль' }]}
          >
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Form.Item
            name="totp"
            label="Код из приложения-аутентификатора"
            rules={[
              { required: true, message: 'Введите код' },
              { pattern: /^\d{6}$/, message: 'Код — 6 цифр' },
            ]}
            normalize={(value: string) => value.replace(/\D/g, '').slice(0, 6)}
          >
            <Input autoComplete="one-time-code" inputMode="numeric" maxLength={6} />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={isPending}>
            Войти
          </Button>
        </Form>
      </Card>
    </Flex>
  );
}
