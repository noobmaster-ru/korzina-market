import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  ExclamationCircleOutlined,
  OrderedListOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import {
  Create,
  CreateButton,
  DeleteButton,
  Edit,
  EditButton,
  List,
  useForm,
  useTable,
} from '@refinedev/antd';
import { type CrudFilter, type HttpError, useGo, useList } from '@refinedev/core';
import type { AdminSupplier, ContactTypeName } from '@tema/contracts';
import {
  App,
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useMemo } from 'react';
import { deleteErrorNotification } from '../api/delete-error.ts';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { useCategoryTree } from '../api/use-category-tree.ts';
import { useMediaRecord } from '../api/use-media-record.ts';
import { ContactWarnings } from '../components/ContactWarnings.tsx';
import { ImagePreview } from '../components/ImagePreview.tsx';
import { SingleImageCard } from '../components/SingleImageCard.tsx';
import { SortableList, useOptimisticOrder } from '../components/SortableList.tsx';
import { rootCategoryOptions } from '../lib/categories.ts';
import {
  CONTACT_TYPE_OPTIONS,
  contactTypeLabel,
  contactWarningText,
  formatDateTime,
} from '../lib/labels.ts';
import { SEARCH_MAX_LENGTH } from '../lib/limits.ts';
import { orderBody } from '../lib/reorder.ts';

// Поставщики (§9, §11): имя (с emoji [9314]), описание, аватар, корневые категории
// (мультивыбор [9315]), порядок (`sort_order`, §19 п. 36), контакты разных типов (§19 п. 37),
// флаг «ТОП недели» — блок «ТОП поставщики недели» на главной [9453], как Hot у товара.
// Категории и контакты уходят в API целиком — сервер заменяет набор.

interface SupplierSearch {
  q?: string;
  category_id?: string;
  is_active?: 'true' | 'false';
  is_top?: 'true' | 'false';
}

/** Метка флага «ТОП недели» в списке и на странице порядка (как Hot у товара). */
const TOP_TAG = <Tag color="gold">ТОП недели</Tag>;

export function SupplierList() {
  const go = useGo();
  const { tree } = useCategoryTree();
  const categoryTitles = useMemo(
    () => new Map(tree.map((root) => [root.id, root.title] as const)),
    [tree],
  );
  const { tableProps, searchFormProps } = useTable<AdminSupplier, HttpError, SupplierSearch>({
    sorters: { initial: [{ field: 'sort_order', order: 'asc' }] },
    onSearch: (values): CrudFilter[] => [
      { field: 'q', operator: 'eq', value: values.q?.trim() || undefined },
      { field: 'category_id', operator: 'eq', value: values.category_id },
      { field: 'is_active', operator: 'eq', value: values.is_active },
      { field: 'is_top', operator: 'eq', value: values.is_top },
    ],
  });

  return (
    <List
      headerButtons={
        <Space>
          <Button icon={<OrderedListOutlined />} onClick={() => go({ to: '/suppliers/order' })}>
            Порядок
          </Button>
          <CreateButton />
        </Space>
      }
    >
      <Form {...searchFormProps} layout="inline" style={{ marginBottom: 16, rowGap: 8 }}>
        <Form.Item name="q">
          <Input.Search
            allowClear
            placeholder="Имя поставщика"
            maxLength={SEARCH_MAX_LENGTH}
            onSearch={() => searchFormProps.form?.submit()}
          />
        </Form.Item>
        <Form.Item name="category_id">
          <Select
            allowClear
            placeholder="Категория"
            style={{ minWidth: 200 }}
            options={rootCategoryOptions(tree)}
            onChange={() => searchFormProps.form?.submit()}
          />
        </Form.Item>
        <Form.Item name="is_active">
          <Select
            allowClear
            placeholder="Показ"
            style={{ minWidth: 150 }}
            options={[
              { value: 'true', label: 'Показываются' },
              { value: 'false', label: 'Выключены' },
            ]}
            onChange={() => searchFormProps.form?.submit()}
          />
        </Form.Item>
        <Form.Item name="is_top">
          <Select
            allowClear
            placeholder="ТОП недели"
            style={{ minWidth: 150 }}
            options={[
              { value: 'true', label: 'В ТОПе' },
              { value: 'false', label: 'Не в ТОПе' },
            ]}
            onChange={() => searchFormProps.form?.submit()}
          />
        </Form.Item>
      </Form>
      <Table {...tableProps} rowKey="id" scroll={{ x: 900 }}>
        <Table.Column<AdminSupplier>
          title=""
          dataIndex="avatar"
          width={64}
          render={(_, supplier) => (
            <ImagePreview sources={supplier.avatar} width={40} height={40} radius={20} />
          )}
        />
        <Table.Column<AdminSupplier>
          title="Поставщик"
          dataIndex="name"
          sorter
          render={(_, supplier) => (
            <Space direction="vertical" size={0}>
              <Space size={4}>
                <Typography.Text strong>{supplier.name}</Typography.Text>
                {supplier.contact_warnings.length > 0 ? (
                  <Tooltip title={supplier.contact_warnings.map(contactWarningText).join('; ')}>
                    <ExclamationCircleOutlined
                      style={{ color: '#faad14' }}
                      aria-label="Контакт в имени"
                    />
                  </Tooltip>
                ) : null}
                {supplier.is_top ? TOP_TAG : null}
              </Space>
              {supplier.is_active ? null : <Tag>выключен</Tag>}
            </Space>
          )}
        />
        <Table.Column<AdminSupplier>
          title="Категории"
          dataIndex="category_ids"
          render={(_, supplier) =>
            supplier.category_ids.map((id) => <Tag key={id}>{categoryTitles.get(id) ?? '…'}</Tag>)
          }
        />
        <Table.Column<AdminSupplier>
          title="Контакты"
          dataIndex="contacts"
          render={(_, supplier) =>
            supplier.contacts.length === 0 ? (
              <Typography.Text type="warning">нет</Typography.Text>
            ) : (
              supplier.contacts.map((contact) => (
                <Tag key={contact.id}>{contactTypeLabel(contact.type)}</Tag>
              ))
            )
          }
        />
        <Table.Column<AdminSupplier> title="Товаров" dataIndex="product_count" width={100} />
        <Table.Column<AdminSupplier> title="Порядок" dataIndex="sort_order" width={110} sorter />
        <Table.Column<AdminSupplier>
          title="Изменён"
          dataIndex="updated_at"
          width={170}
          sorter
          render={(value: string) => formatDateTime(value)}
        />
        <Table.Column<AdminSupplier>
          title=""
          width={100}
          render={(_, supplier) => (
            <Space size={4}>
              <EditButton hideText size="small" recordItemId={supplier.id} />
              <DeleteButton
                hideText
                size="small"
                recordItemId={supplier.id}
                // Поставщика с товарами API не удаляет (409): объясняем, что делать.
                disabled={supplier.product_count > 0}
                title={
                  supplier.product_count > 0
                    ? 'Нельзя удалить: у поставщика есть товары. Удалите их или выключите поставщика.'
                    : undefined
                }
                errorNotification={deleteErrorNotification(
                  'Поставщика не удалось удалить',
                  'У поставщика есть товары — удалите их или выключите поставщика.',
                )}
                confirmTitle="Удалить поставщика?"
                confirmOkText="Удалить"
                confirmCancelText="Отмена"
              />
            </Space>
          )}
        />
      </Table>
    </List>
  );
}

/** Порядок списка поставщиков в Mini App (§19 п. 36): перетаскиванием, все сразу. */
export function SupplierOrder() {
  const { result, query } = useList<AdminSupplier>({
    resource: 'suppliers',
    pagination: { mode: 'off' },
    sorters: [{ field: 'sort_order', order: 'asc' }],
  });
  const { run } = useAdminAction();
  const suppliers = useOptimisticOrder(result.data, (next) =>
    run({
      method: 'put',
      url: adminPaths.order('suppliers'),
      values: orderBody(next),
      invalidate: { resource: 'suppliers' },
    }),
  );

  return (
    <List title="Порядок поставщиков" resource="suppliers" canCreate={false}>
      <Typography.Paragraph type="secondary">
        В таком порядке поставщики идут в списке Mini App (при равном порядке — по имени).
        Перетащите за ручку; сохраняется сразу.
      </Typography.Paragraph>
      {!query.isLoading && result.data.length === 0 ? (
        <Empty description="Поставщиков пока нет" />
      ) : null}
      <SortableList
        items={suppliers.items}
        onReorder={suppliers.reorder}
        disabled={suppliers.saving}
        renderItem={(supplier, handle, index) => (
          <Card size="small">
            <Space>
              {handle}
              <Typography.Text type="secondary" style={{ minWidth: 32 }}>
                {index + 1}
              </Typography.Text>
              <ImagePreview sources={supplier.avatar} width={32} height={32} radius={16} />
              <Typography.Text>{supplier.name}</Typography.Text>
              {supplier.is_top ? TOP_TAG : null}
              {supplier.is_active ? null : <Tag>выключен</Tag>}
            </Space>
          </Card>
        )}
      />
    </List>
  );
}

interface SupplierFormValues {
  name: string;
  description?: string | null;
  category_ids?: string[];
  contacts?: { type: ContactTypeName; value: string }[];
  sort_order?: number | null;
  is_active: boolean;
  is_top: boolean;
}

/** Пустое описание — `null`; порядок без значения не отправляем (сервер поставит сам). */
function normalizeSupplier(values: SupplierFormValues): SupplierFormValues {
  const description = values.description?.trim();
  const { sort_order, ...rest } = values;
  return {
    ...rest,
    description: description ? description : null,
    category_ids: values.category_ids ?? [],
    contacts: (values.contacts ?? []).map((contact) => ({
      type: contact.type,
      value: contact.value.trim(),
    })),
    ...(sort_order === null || sort_order === undefined ? {} : { sort_order }),
  };
}

function ContactRow({
  name,
  index,
  count,
  move,
  remove,
}: {
  name: number;
  index: number;
  count: number;
  move: (from: number, to: number) => void;
  remove: (name: number) => void;
}) {
  const type = Form.useWatch<ContactTypeName | undefined>(['contacts', name, 'type']);
  const placeholder =
    CONTACT_TYPE_OPTIONS.find((option) => option.value === type)?.placeholder ?? '';
  return (
    <Flex gap={8} align="start" wrap>
      <Form.Item
        name={[name, 'type']}
        rules={[{ required: true, message: 'Тип' }]}
        style={{ marginBottom: 0, width: 160 }}
      >
        <Select options={CONTACT_TYPE_OPTIONS.map(({ value, label }) => ({ value, label }))} />
      </Form.Item>
      <Form.Item
        name={[name, 'value']}
        rules={[{ required: true, whitespace: true, message: 'Введите контакт' }]}
        style={{ marginBottom: 0, flex: '1 1 260px' }}
      >
        <Input placeholder={placeholder} maxLength={2048} />
      </Form.Item>
      <Space size={0}>
        <Button
          type="text"
          icon={<ArrowUpOutlined />}
          aria-label="Выше"
          disabled={index === 0}
          onClick={() => move(index, index - 1)}
        />
        <Button
          type="text"
          icon={<ArrowDownOutlined />}
          aria-label="Ниже"
          disabled={index === count - 1}
          onClick={() => move(index, index + 1)}
        />
        <Button
          type="text"
          danger
          icon={<DeleteOutlined />}
          aria-label="Удалить контакт"
          onClick={() => remove(name)}
        />
      </Space>
    </Flex>
  );
}

/** Контакты (§19 п. 37): тип и значение; ошибки сервера — `fields['contacts.N.value']`. */
function ContactsField() {
  return (
    <Form.List name="contacts">
      {(fields, { add, remove, move }) => (
        <Flex vertical gap={8}>
          {fields.map((field, index) => (
            <ContactRow
              key={field.key}
              name={field.name}
              index={index}
              count={fields.length}
              move={move}
              remove={remove}
            />
          ))}
          <div>
            <Button
              type="dashed"
              icon={<PlusOutlined />}
              disabled={fields.length >= 20}
              onClick={() => add({ type: 'telegram', value: '' })}
            >
              Контакт
            </Button>
          </div>
        </Flex>
      )}
    </Form.List>
  );
}

function SupplierFields() {
  const { tree } = useCategoryTree();
  return (
    <>
      <Form.Item
        name="name"
        label="Имя"
        rules={[{ required: true, whitespace: true, message: 'Введите имя' }]}
        extra="Как у поставщика, можно с emoji."
      >
        <Input maxLength={200} />
      </Form.Item>
      <Form.Item name="description" label="Описание">
        <Input.TextArea autoSize={{ minRows: 3, maxRows: 12 }} maxLength={5000} showCount />
      </Form.Item>
      <Form.Item
        name="category_ids"
        label="Категории"
        extra="Корневые категории: по ним работает фильтр поставщиков."
      >
        <Select
          mode="multiple"
          allowClear
          placeholder="Выберите категории"
          options={rootCategoryOptions(tree)}
          optionFilterProp="label"
        />
      </Form.Item>
      <Form.Item
        label="Контакты"
        extra="В таком порядке контакты показываются в шторке. Ссылку сервер приведёт к единому виду."
      >
        <ContactsField />
      </Form.Item>
      <Form.Item
        name="sort_order"
        label="Порядок"
        extra="Меньше — выше в списке. Удобнее менять перетаскиванием на странице «Порядок»."
      >
        <InputNumber min={-1_000_000} max={1_000_000} precision={0} style={{ width: 160 }} />
      </Form.Item>
      <Form.Item
        name="is_active"
        label="Показывать в Mini App"
        valuePropName="checked"
        extra="Выключенный поставщик и его товары не видны покупателям."
      >
        <Switch />
      </Form.Item>
      <Form.Item
        name="is_top"
        label="ТОП недели"
        valuePropName="checked"
        extra="Блок «ТОП поставщики недели» на главной: первые три показываемых поставщика с отметкой, в порядке списка. Без доступа (подписки или пробного периода) на месте блока — карточка подписки."
      >
        <Switch />
      </Form.Item>
    </>
  );
}

/**
 * Контакт в имени (оно видно без подписки в карточке товара) — сразу уведомлением после
 * сохранения; на странице правки его покажет Alert. Как у товара (products.tsx).
 */
function useWarnAboutContacts() {
  const { notification } = App.useApp();
  return (supplier: AdminSupplier | undefined) => {
    if (supplier && supplier.contact_warnings.length > 0) {
      notification.warning({
        message: 'Сохранено, но в имени похоже на контакт',
        description: supplier.contact_warnings.map(contactWarningText).join('; '),
      });
    }
  };
}

// Отправка — через formProps.onFinish: у Refine он с `.catch`, и отказ сохранения (уведомление
// и ошибки полей уже показаны) не уходит в unhandledrejection, в отличие от onFinish из useForm.
export function SupplierCreate() {
  const warn = useWarnAboutContacts();
  const { formProps, saveButtonProps } = useForm<AdminSupplier, HttpError, SupplierFormValues>({
    redirect: 'edit',
    onMutationSuccess: (response) => warn(response.data),
  });
  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        initialValues={{ is_active: true, is_top: false, category_ids: [], contacts: [] }}
        onFinish={(values) => formProps.onFinish?.(normalizeSupplier(values))}
      >
        <SupplierFields />
      </Form>
      <Typography.Paragraph type="secondary" style={{ marginTop: 16 }}>
        Аватар можно загрузить после сохранения.
      </Typography.Paragraph>
    </Create>
  );
}

export function SupplierEdit() {
  const warn = useWarnAboutContacts();
  const { formProps, saveButtonProps, id, query } = useForm<
    AdminSupplier,
    HttpError,
    SupplierFormValues
  >({
    redirect: false,
    onMutationSuccess: (response) => warn(response.data),
  });
  const supplierId = id === undefined ? undefined : String(id);
  return (
    <>
      <Edit saveButtonProps={saveButtonProps}>
        <ContactWarnings warnings={query?.data?.data.contact_warnings} subject="supplier" />
        <Form
          {...formProps}
          layout="vertical"
          onFinish={(values) => formProps.onFinish?.(normalizeSupplier(values))}
        >
          <SupplierFields />
        </Form>
      </Edit>
      {supplierId ? <SupplierAvatar id={supplierId} /> : null}
    </>
  );
}

const AVATAR_HEIGHT = 68;

function SupplierAvatar({ id }: { id: string }) {
  const { run, isPending } = useAdminAction();
  const media = useMediaRecord<AdminSupplier>({
    resource: 'suppliers',
    id,
    imageOf: (supplier) => supplier.avatar?.webp.x2 ?? null,
    revisionOf: (supplier) => supplier.updated_at,
    pending: (supplier) => supplier.avatar_pending,
  });
  const supplier = media.record;
  if (!supplier) {
    return null;
  }
  const avatar = supplier.avatar;
  // `supplier-hero`: высота 68, ширина по пропорциям фото (§5.4, на 9317 — 47×68).
  const width = avatar ? Math.round((AVATAR_HEIGHT * avatar.width) / avatar.height) : AVATAR_HEIGHT;
  return (
    <SingleImageCard
      title="Аватар"
      hint="Подойдёт любое фото JPEG, PNG, WebP или AVIF до 20 МБ — обрежем и уменьшим сами. В списке поставщиков — квадрат 68×68, на странице поставщика — высота 68 с исходными пропорциями. Без аватара — иконка магазина."
      preview={<ImagePreview sources={avatar} width={width} height={AVATAR_HEIGHT} fit="contain" />}
      hasImage={avatar !== null}
      processing={media.processing}
      timedOut={media.timedOut}
      deleting={isPending}
      onUploaded={async (uploadKey) => {
        await run({
          method: 'put',
          url: adminPaths.supplierAvatar(id),
          values: { upload_key: uploadKey },
          // Ошибку показывает ImageUploader («загружено, но не привязано»).
          notifyError: false,
        });
        media.awaitChange();
      }}
      onDelete={async () => {
        await run({ method: 'delete', url: adminPaths.supplierAvatar(id) });
        await media.refetch();
      }}
    />
  );
}
