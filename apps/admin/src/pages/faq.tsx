import { EditOutlined } from '@ant-design/icons';
import { Create, DeleteButton, Edit, List, useForm } from '@refinedev/antd';
import { type HttpError, useList, useNavigation } from '@refinedev/core';
import type { AdminFaqItem } from '@tema/contracts';
import {
  Button,
  Card,
  Col,
  Empty,
  Flex,
  Form,
  Input,
  Row,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { FaqBlocksEditor, FaqBlocksPreview } from '../components/FaqBlocksEditor.tsx';
import { SortableList, useOptimisticOrder } from '../components/SortableList.tsx';
import {
  emptyBlock,
  type FaqBlock,
  normalizeBlocks,
  previewText,
  validateBlocks,
} from '../lib/faq-blocks.ts';
import { orderBody } from '../lib/reorder.ts';

// FAQ приложения (§11, скрины 9306–9313): вопрос, ответ из абзацев и маркированных списков,
// порядок пунктов перетаскиванием. FAQ бота (B3) — тексты бота, этап 4.

export function FaqList() {
  const { result, query } = useList<AdminFaqItem>({
    resource: 'faq',
    pagination: { mode: 'off' },
    sorters: [{ field: 'sort_order', order: 'asc' }],
  });
  const { edit } = useNavigation();
  const { run } = useAdminAction();
  const items = useOptimisticOrder(result.data, (next) =>
    run({
      method: 'put',
      url: adminPaths.order('faq'),
      values: orderBody(next),
      invalidate: { resource: 'faq' },
    }),
  );

  return (
    <List>
      <Typography.Paragraph type="secondary">
        Вопросы в профиле Mini App — в этом порядке. Перетащите за ручку, чтобы поменять.
      </Typography.Paragraph>
      {!query.isLoading && result.data.length === 0 ? (
        <Empty description="Вопросов пока нет" />
      ) : null}
      <SortableList
        items={items.items}
        onReorder={items.reorder}
        disabled={items.saving}
        renderItem={(item, handle) => (
          <Card size="small">
            <Flex align="center" justify="space-between" gap={12}>
              <Space align="start">
                {handle}
                <Flex vertical>
                  <Space size={4}>
                    <Typography.Text strong>{item.question}</Typography.Text>
                    {item.is_active ? null : <Tag>скрыт</Tag>}
                  </Space>
                  <Typography.Text type="secondary">
                    {previewText(item.answer_blocks)}
                  </Typography.Text>
                </Flex>
              </Space>
              <Space size={4}>
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  aria-label="Изменить"
                  onClick={() => edit('faq', item.id)}
                />
                <DeleteButton
                  size="small"
                  hideText
                  resource="faq"
                  recordItemId={item.id}
                  confirmTitle="Удалить вопрос?"
                  confirmOkText="Удалить"
                  confirmCancelText="Отмена"
                />
              </Space>
            </Flex>
          </Card>
        )}
      />
    </List>
  );
}

interface FaqFormValues {
  question: string;
  answer_blocks: FaqBlock[];
  is_active: boolean;
}

function normalizeFaq(values: FaqFormValues): FaqFormValues {
  return {
    ...values,
    question: values.question.trim(),
    answer_blocks: normalizeBlocks(values.answer_blocks),
  };
}

function FaqFields() {
  const blocks = Form.useWatch<FaqBlock[] | undefined>('answer_blocks');
  return (
    <Row gutter={24}>
      <Col xs={24} lg={14}>
        <Form.Item
          name="question"
          label="Вопрос"
          rules={[{ required: true, whitespace: true, message: 'Введите вопрос' }]}
        >
          <Input.TextArea autoSize={{ minRows: 1, maxRows: 4 }} maxLength={500} />
        </Form.Item>
        <Form.Item
          name="answer_blocks"
          label="Ответ"
          rules={[
            {
              validator: (_, value: FaqBlock[] | undefined) => {
                const error = validateBlocks(value);
                return error ? Promise.reject(new Error(error)) : Promise.resolve();
              },
            },
          ]}
        >
          <FaqBlocksEditor />
        </Form.Item>
        <Form.Item name="is_active" label="Показывать в Mini App" valuePropName="checked">
          <Switch />
        </Form.Item>
      </Col>
      <Col xs={24} lg={10}>
        <Card size="small" title="Как увидит пользователь" type="inner">
          <FaqBlocksPreview blocks={normalizeBlocks(blocks)} />
        </Card>
      </Col>
    </Row>
  );
}

// Отправка — через formProps.onFinish: у Refine он с `.catch`, и отказ сохранения (уведомление
// и ошибки полей уже показаны) не уходит в unhandledrejection, в отличие от onFinish из useForm.
export function FaqCreate() {
  const { formProps, saveButtonProps } = useForm<AdminFaqItem, HttpError, FaqFormValues>({
    redirect: 'list',
  });
  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        initialValues={{ is_active: true, answer_blocks: [emptyBlock('paragraph')] }}
        onFinish={(values) => formProps.onFinish?.(normalizeFaq(values))}
      >
        <FaqFields />
      </Form>
    </Create>
  );
}

export function FaqEdit() {
  const { formProps, saveButtonProps } = useForm<AdminFaqItem, HttpError, FaqFormValues>({
    redirect: 'list',
  });
  return (
    <Edit saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        onFinish={(values) => formProps.onFinish?.(normalizeFaq(values))}
      >
        <FaqFields />
      </Form>
    </Edit>
  );
}
