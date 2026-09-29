import { useForm } from '@refinedev/antd';
import { type HttpError, useList } from '@refinedev/core';
import type { AdminPlan, AdminSettings } from '@tema/contracts';
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Radio,
  Row,
  Spin,
  Switch,
  Typography,
} from 'antd';
import { SINGLETON_ID } from '../api/resources.ts';
import { formatDateTime } from '../lib/labels.ts';
import { rubInputProps } from '../lib/money.ts';

// Настройки (§11), только роль admin [уточнить]:
// - флаги оплаты (§8.2) — работают без релиза, страховка на случай предупреждения Telegram;
// - kzt_markup — наценка на курс ЦБ (§8.5, §19 п. 14: по умолчанию 0);
// - duplicate_policy — дубль оплаты: возврат или +период (§19 п. 9: возврат);
// - лимиты запросов (§6.4) и задержка FAQ бота (§10: 660 с);
// - контакт поддержки `{SUPPORT}` в ответах бота (§7.2): username Telegram, «@» можно не писать;
// - тариф (`plans`, §8.1): правятся только price_rub, price_xtr (299 ⭐), trial_days (§11).
//   Название, подпись периода и длина периода — только чтение: их нет в §11, а период у Stars
//   строго 30 дней (§8.1, §19 п. 5 [уточнить]) — admin API их не принимает.
// Выключать действующий тариф здесь нельзя: без него шторка оплаты и bootstrap не работают
// (отчёт этапа 1: loadPaywall бросает ошибку) — переключателя `is_active` в форме нет.

type SettingsFormValues = Omit<AdminSettings, 'catalog_version' | 'updated_at'>;
type PlanFormValues = Pick<AdminPlan, 'price_rub' | 'price_xtr' | 'trial_days'>;

export function SettingsPage() {
  return (
    <div>
      <Typography.Title level={3} style={{ marginTop: 0 }}>
        Настройки
      </Typography.Title>
      <Row gutter={[24, 24]}>
        <Col xs={24} xl={12}>
          <ServiceSettingsCard />
        </Col>
        <Col xs={24} xl={12}>
          <PlanCard />
        </Col>
      </Row>
    </div>
  );
}

function ServiceSettingsCard() {
  const { formProps, saveButtonProps, query } = useForm<
    AdminSettings,
    HttpError,
    SettingsFormValues
  >({
    resource: 'settings',
    action: 'edit',
    id: SINGLETON_ID,
    redirect: false,
  });
  const settings = query?.data?.data;

  return (
    <Card
      title="Оплата и сервис"
      extra={
        <Button type="primary" {...saveButtonProps}>
          Сохранить
        </Button>
      }
    >
      {/* Spin, а не Card loading: форма должна быть смонтирована, пока грузится запись. */}
      <Spin spinning={query?.isLoading ?? false}>
        <Form {...formProps} layout="vertical">
          <Typography.Title level={5}>Способы оплаты</Typography.Title>
          <Form.Item name="yookassa_enabled_in_bot" label="ЮKassa в боте" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item
            name="yookassa_enabled_in_miniapp"
            label="ЮKassa в Mini App"
            valuePropName="checked"
          >
            <Switch />
          </Form.Item>
          <Form.Item name="stars_enabled" label="Telegram Stars" valuePropName="checked">
            <Switch />
          </Form.Item>
          <Form.Item
            name="duplicate_policy"
            label="Повторная оплата того же периода"
            extra="Дубль — вторая успешная оплата, например обеих ссылок на оплату или при уже оплаченной подписке с автопродлением."
          >
            <Radio.Group
              options={[
                { value: 'refund', label: 'Вернуть деньги' },
                { value: 'extend', label: 'Продлить на период' },
              ]}
            />
          </Form.Item>

          <Typography.Title level={5}>Курс тенге</Typography.Title>
          <Form.Item
            name="kzt_markup_percent"
            label="Наценка на курс ЦБ, %"
            extra="Цены в ₸ считаются по курсу ЦБ РФ с этой наценкой; 0 — без наценки."
          >
            <InputNumber min={0} max={1000} precision={2} step={0.5} style={{ width: 160 }} />
          </Form.Item>

          <Typography.Title level={5}>Лимиты и FAQ бота</Typography.Title>
          <Form.Item
            name="rate_limit_per_min"
            label="Запросов в минуту на пользователя"
            rules={[{ required: true }]}
          >
            <InputNumber min={1} max={100_000} precision={0} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item
            name="search_rate_limit_per_min"
            label="Поисковых запросов в минуту на пользователя"
            rules={[{ required: true }]}
          >
            <InputNumber min={1} max={100_000} precision={0} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item
            name="faq_delay_s"
            label="FAQ бота после старта триала, секунд"
            rules={[{ required: true }]}
          >
            <InputNumber min={0} max={86_400} precision={0} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item
            name="support_username"
            label="Поддержка в сообщениях бота"
            extra="Username в Telegram — подставляется вместо {SUPPORT} в ответе «Тех поддержка», /paysupport и других сообщениях. Пусто — без контакта."
            normalize={(value: string) => (value === '' ? null : value)}
          >
            <Input addonBefore="@" placeholder="username" style={{ width: 280 }} />
          </Form.Item>
        </Form>
      </Spin>
      {settings ? (
        <Descriptions size="small" column={1} style={{ marginTop: 8 }}>
          <Descriptions.Item label="Версия каталога">{settings.catalog_version}</Descriptions.Item>
          <Descriptions.Item label="Изменены">
            {formatDateTime(settings.updated_at)}
          </Descriptions.Item>
        </Descriptions>
      ) : null}
    </Card>
  );
}

function PlanCard() {
  const { result, query } = useList<AdminPlan>({
    resource: 'plans',
    pagination: { mode: 'off' },
    sorters: [{ field: 'created_at', order: 'desc' }],
  });
  const plan = result.data.find((item) => item.is_active);

  if (!query.isLoading && !plan) {
    return (
      <Card title="Тариф">
        <Alert
          type="error"
          showIcon
          message="Нет действующего тарифа"
          description="Без него Mini App не может показать шторку оплаты. Обратитесь к разработчикам."
        />
      </Card>
    );
  }
  return plan ? <PlanForm planId={plan.id} /> : <Card title="Тариф" loading />;
}

function PlanForm({ planId }: { planId: string }) {
  const { formProps, saveButtonProps, query } = useForm<AdminPlan, HttpError, PlanFormValues>({
    resource: 'plans',
    action: 'edit',
    id: planId,
    redirect: false,
  });
  const plan = query?.data?.data;
  return (
    <Card
      title="Тариф"
      extra={
        <Button type="primary" {...saveButtonProps}>
          Сохранить
        </Button>
      }
    >
      <Spin spinning={query?.isLoading ?? false}>
        <Form {...formProps} layout="vertical">
          <Form.Item
            name="price_rub"
            label="Цена, ₽"
            rules={[{ required: true, message: 'Введите цену' }]}
            {...rubInputProps}
          >
            <InputNumber min={0.01} step={1} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item
            name="price_xtr"
            label="Цена в Telegram Stars, ⭐"
            rules={[{ required: true }]}
          >
            <InputNumber min={1} max={100_000} precision={0} style={{ width: 160 }} />
          </Form.Item>
          <Form.Item
            name="trial_days"
            label="Бесплатный период, дней"
            rules={[{ required: true }]}
            extra="Триал начинается с /start в боте, карта не нужна."
          >
            <InputNumber min={0} max={365} precision={0} style={{ width: 160 }} />
          </Form.Item>
        </Form>
      </Spin>
      {plan ? (
        <>
          {/* Только чтение (§11): период у Stars строго 30 дней (§8.1, §19 п. 5). */}
          <Descriptions size="small" column={1} style={{ marginTop: 8 }}>
            <Descriptions.Item label="Название">{plan.title}</Descriptions.Item>
            <Descriptions.Item label="Подпись периода">{plan.period_label}</Descriptions.Item>
            <Descriptions.Item label="Оплаченный период">{plan.period_days} дн.</Descriptions.Item>
            <Descriptions.Item label="Изменён">{formatDateTime(plan.updated_at)}</Descriptions.Item>
          </Descriptions>
          <Typography.Text type="secondary">
            Название, подпись и период здесь не меняются: подписка Telegram Stars длится строго 30
            дней, и у ЮKassa период такой же.
          </Typography.Text>
        </>
      ) : null}
    </Card>
  );
}
