import { DeleteOutlined, ExclamationCircleOutlined, SyncOutlined } from '@ant-design/icons';
import {
  Create,
  DeleteButton,
  Edit,
  EditButton,
  List,
  useForm,
  useSelect,
  useTable,
} from '@refinedev/antd';
import type { CrudFilter, HttpError } from '@refinedev/core';
import type { AdminProduct, AdminProductImage, AdminSupplier } from '@tema/contracts';
import {
  App,
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  InputNumber,
  Popconfirm,
  Radio,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  TreeSelect,
  Typography,
} from 'antd';
import { type ReactNode, useMemo } from 'react';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { useCategoryTree } from '../api/use-category-tree.ts';
import { useMediaRecord } from '../api/use-media-record.ts';
import { ContactWarnings } from '../components/ContactWarnings.tsx';
import { ImagePreview } from '../components/ImagePreview.tsx';
import { LazyImageUploader as ImageUploader } from '../components/LazyImageUploader.tsx';
import { SortableList, useOptimisticOrder } from '../components/SortableList.tsx';
import { categoryTreeOptions } from '../lib/categories.ts';
import {
  contactWarningText,
  formatDateTime,
  PRODUCT_STATUS_COLOR,
  PRODUCT_STATUS_LABEL,
} from '../lib/labels.ts';
import { SEARCH_MAX_LENGTH } from '../lib/limits.ts';
import { formatRub, rubInputProps } from '../lib/money.ts';
import { orderBody } from '../lib/reorder.ts';

// Товары (§9, §11): статусы draft/published/archived, Hot (ручной флаг, §19 п. 19), цена и
// старая цена в ₽ (в API — копейки; старая цена — «Акции», §19 п. 31), фото через Uppy с
// порядком перетаскиванием (первое — обложка). Предупреждения CatalogWriter о контактах
// в тексте (§6.2 п. 4) — модератору, сохранение они не блокируют.

type ProductStatus = AdminProduct['status'];
const STATUSES: readonly ProductStatus[] = ['draft', 'published', 'archived'];

interface ProductSearch {
  q?: string;
  supplier_id?: string;
  category_id?: string;
  status?: ProductStatus;
  is_hot?: 'true' | 'false';
  has_old_price?: 'true' | 'false';
}

function useSupplierSelect(defaultValue?: string) {
  return useSelect<AdminSupplier>({
    resource: 'suppliers',
    optionLabel: 'name',
    optionValue: 'id',
    defaultValue,
    sorters: [{ field: 'name', order: 'asc' }],
    pagination: { pageSize: 50 },
    debounce: 300,
    onSearch: (value) => [{ field: 'q', operator: 'eq', value: value.trim() || undefined }],
  });
}

function PriceCell({ product }: { product: AdminProduct }) {
  return (
    <Space direction="vertical" size={0}>
      <Typography.Text>{formatRub(product.price_rub)}</Typography.Text>
      {product.old_price_rub !== null ? (
        <Space size={4}>
          <Typography.Text delete type="secondary">
            {formatRub(product.old_price_rub)}
          </Typography.Text>
          {product.discount_percent !== null ? (
            <Tag color={product.discount_percent >= 50 ? 'red' : 'lime'}>
              −{product.discount_percent}%
            </Tag>
          ) : null}
        </Space>
      ) : null}
    </Space>
  );
}

function coverOf(product: AdminProduct): AdminProductImage | undefined {
  return product.images.find((image) => image.status === 'ready');
}

export function ProductList() {
  const { tree } = useCategoryTree();
  const treeData = useMemo(() => categoryTreeOptions(tree), [tree]);
  const { selectProps: supplierSelectProps } = useSupplierSelect();
  const { tableProps, searchFormProps } = useTable<AdminProduct, HttpError, ProductSearch>({
    sorters: { initial: [{ field: 'created_at', order: 'desc' }] },
    onSearch: (values): CrudFilter[] => [
      { field: 'q', operator: 'eq', value: values.q?.trim() || undefined },
      { field: 'supplier_id', operator: 'eq', value: values.supplier_id },
      { field: 'category_id', operator: 'eq', value: values.category_id },
      { field: 'status', operator: 'eq', value: values.status },
      { field: 'is_hot', operator: 'eq', value: values.is_hot },
      { field: 'has_old_price', operator: 'eq', value: values.has_old_price },
    ],
  });
  const submit = () => searchFormProps.form?.submit();

  return (
    <List>
      <Form {...searchFormProps} layout="inline" style={{ marginBottom: 16, rowGap: 8 }}>
        <Form.Item name="q">
          <Input.Search
            allowClear
            placeholder="Название"
            maxLength={SEARCH_MAX_LENGTH}
            onSearch={submit}
          />
        </Form.Item>
        <Form.Item name="supplier_id">
          <Select
            {...supplierSelectProps}
            allowClear
            placeholder="Поставщик"
            style={{ minWidth: 200 }}
            onChange={submit}
          />
        </Form.Item>
        <Form.Item name="category_id">
          <TreeSelect
            allowClear
            treeData={treeData}
            showSearch
            treeNodeFilterProp="title"
            placeholder="Категория"
            style={{ minWidth: 200 }}
            onChange={submit}
          />
        </Form.Item>
        <Form.Item name="status">
          <Select
            allowClear
            placeholder="Статус"
            style={{ minWidth: 140 }}
            options={STATUSES.map((value) => ({ value, label: PRODUCT_STATUS_LABEL[value] }))}
            onChange={submit}
          />
        </Form.Item>
        <Form.Item name="is_hot">
          <Select
            allowClear
            placeholder="Hot"
            style={{ minWidth: 110 }}
            options={[
              { value: 'true', label: 'Hot' },
              { value: 'false', label: 'Не Hot' },
            ]}
            onChange={submit}
          />
        </Form.Item>
        <Form.Item name="has_old_price">
          <Select
            allowClear
            placeholder="Скидка"
            style={{ minWidth: 150 }}
            options={[
              { value: 'true', label: 'Со скидкой' },
              { value: 'false', label: 'Без скидки' },
            ]}
            onChange={submit}
          />
        </Form.Item>
      </Form>
      <Table {...tableProps} rowKey="id" scroll={{ x: 1100 }}>
        <Table.Column<AdminProduct>
          title=""
          width={72}
          render={(_, product) => (
            <ImagePreview sources={coverOf(product)?.preview} width={45} height={55} />
          )}
        />
        <Table.Column<AdminProduct>
          title="Товар"
          dataIndex="title"
          sorter
          render={(_, product) => (
            <Space direction="vertical" size={0}>
              <Space size={4}>
                <Typography.Text strong>{product.title}</Typography.Text>
                {product.contact_warnings.length > 0 ? (
                  <Tooltip title={product.contact_warnings.map(contactWarningText).join('; ')}>
                    <ExclamationCircleOutlined
                      style={{ color: '#faad14' }}
                      aria-label="Контакт в тексте"
                    />
                  </Tooltip>
                ) : null}
                {product.is_hot ? <Tag color="volcano">Hot</Tag> : null}
              </Space>
              <Typography.Text type="secondary">
                {product.supplier.name} · {product.category.title}
              </Typography.Text>
            </Space>
          )}
        />
        <Table.Column<AdminProduct>
          title="Цена"
          dataIndex="price_rub"
          sorter
          width={150}
          render={(_, product) => <PriceCell product={product} />}
        />
        <Table.Column<AdminProduct>
          title="Статус"
          dataIndex="status"
          width={130}
          render={(status: ProductStatus) => (
            <Tag color={PRODUCT_STATUS_COLOR[status]}>{PRODUCT_STATUS_LABEL[status]}</Tag>
          )}
        />
        <Table.Column<AdminProduct>
          title="Опубликован"
          dataIndex="published_at"
          sorter
          width={170}
          render={(value: string | null) => formatDateTime(value)}
        />
        <Table.Column<AdminProduct>
          title="Создан"
          dataIndex="created_at"
          sorter
          width={170}
          render={(value: string) => formatDateTime(value)}
        />
        <Table.Column<AdminProduct>
          title=""
          width={100}
          render={(_, product) => (
            <Space size={4}>
              <EditButton hideText size="small" recordItemId={product.id} />
              <DeleteButton
                hideText
                size="small"
                recordItemId={product.id}
                confirmTitle="Удалить товар?"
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

interface ProductFormValues {
  supplier_id: string;
  category_id: string;
  title: string;
  description?: string | null;
  price_rub: number;
  old_price_rub?: number | null;
  is_hot: boolean;
  status: ProductStatus;
}

type ProductRecord = AdminProduct & Pick<ProductFormValues, 'supplier_id' | 'category_id'>;

function toFormRecord(product: AdminProduct): ProductRecord {
  return { ...product, supplier_id: product.supplier.id, category_id: product.category.id };
}

function normalizeProduct(values: ProductFormValues): ProductFormValues {
  const description = values.description?.trim();
  return {
    ...values,
    description: description ? description : null,
    old_price_rub: values.old_price_rub ?? null,
  };
}

function ProductFields({ supplierId }: { supplierId?: string }) {
  const { tree } = useCategoryTree();
  const treeData = useMemo(() => categoryTreeOptions(tree, { leafOnly: true }), [tree]);
  const { selectProps } = useSupplierSelect(supplierId);
  return (
    <>
      <Form.Item
        name="supplier_id"
        label="Поставщик"
        rules={[{ required: true, message: 'Выберите поставщика' }]}
      >
        <Select {...selectProps} placeholder="Начните вводить имя" />
      </Form.Item>
      <Form.Item
        name="category_id"
        label="Подкатегория"
        rules={[{ required: true, message: 'Выберите подкатегорию' }]}
      >
        <TreeSelect
          treeData={treeData}
          showSearch
          treeNodeFilterProp="title"
          treeDefaultExpandAll
          placeholder="Подкатегория"
        />
      </Form.Item>
      <Form.Item
        name="title"
        label="Название"
        rules={[{ required: true, whitespace: true, message: 'Введите название' }]}
      >
        <Input maxLength={300} />
      </Form.Item>
      <Form.Item
        name="description"
        label="Описание"
        extra="Без контактов поставщика: товар видят и пользователи без подписки."
      >
        <Input.TextArea autoSize={{ minRows: 4, maxRows: 16 }} maxLength={10_000} showCount />
      </Form.Item>
      <Flex gap={16} wrap>
        <Form.Item
          name="price_rub"
          label="Цена, ₽"
          rules={[{ required: true, message: 'Введите цену' }]}
          {...rubInputProps}
        >
          <InputNumber min={0} step={1} style={{ width: 180 }} />
        </Form.Item>
        <Form.Item
          name="old_price_rub"
          label="Старая цена, ₽"
          extra="Есть старая цена — товар в «Акциях» со скидкой."
          dependencies={['price_rub']}
          rules={[
            ({ getFieldValue }) => ({
              validator(_, value: number | null | undefined) {
                const price = getFieldValue('price_rub') as number | null | undefined;
                if (
                  value === null ||
                  value === undefined ||
                  price === null ||
                  price === undefined
                ) {
                  return Promise.resolve();
                }
                return value > price
                  ? Promise.resolve()
                  : Promise.reject(new Error('Старая цена должна быть больше цены'));
              },
            }),
          ]}
          {...rubInputProps}
        >
          <InputNumber min={0} step={1} style={{ width: 180 }} />
        </Form.Item>
      </Flex>
      <Form.Item
        name="is_hot"
        label="Hot"
        valuePropName="checked"
        extra="Карусель «ТОП товары недели» на главной и список «Горячие предложения». Со скидкой не связан."
      >
        <Switch />
      </Form.Item>
      <Form.Item name="status" label="Статус" rules={[{ required: true }]}>
        <Radio.Group
          optionType="button"
          options={STATUSES.map((value) => ({ value, label: PRODUCT_STATUS_LABEL[value] }))}
        />
      </Form.Item>
    </>
  );
}

/** Предупреждения из ответа сохранения — сразу уведомлением (на странице их покажет Alert). */
function useWarnAboutContacts() {
  const { notification } = App.useApp();
  return (product: AdminProduct | undefined) => {
    if (product && product.contact_warnings.length > 0) {
      notification.warning({
        message: 'Сохранено, но в тексте похоже на контакт',
        description: product.contact_warnings.map(contactWarningText).join('; '),
      });
    }
  };
}

// Отправка — через formProps.onFinish: у Refine он с `.catch`, и отказ сохранения (уведомление
// и ошибки полей уже показаны) не уходит в unhandledrejection, в отличие от onFinish из useForm.
export function ProductCreate() {
  const warn = useWarnAboutContacts();
  const { formProps, saveButtonProps } = useForm<AdminProduct, HttpError, ProductFormValues>({
    redirect: 'edit',
    onMutationSuccess: (response) => warn(response.data),
  });
  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        initialValues={{ status: 'draft', is_hot: false }}
        onFinish={(values) => formProps.onFinish?.(normalizeProduct(values))}
      >
        <ProductFields />
      </Form>
      <Typography.Paragraph type="secondary" style={{ marginTop: 16 }}>
        Фото можно добавить после сохранения.
      </Typography.Paragraph>
    </Create>
  );
}

export function ProductEdit() {
  const warn = useWarnAboutContacts();
  const { formProps, saveButtonProps, id, query } = useForm<
    AdminProduct,
    HttpError,
    ProductFormValues,
    ProductRecord
  >({
    redirect: false,
    onMutationSuccess: (response) => warn(response.data),
    // В записи поставщик и подкатегория — объекты, в форме — id (как в PATCH).
    queryOptions: { select: (response) => ({ ...response, data: toFormRecord(response.data) }) },
  });
  const product = query?.data?.data;
  const productId = id === undefined ? undefined : String(id);
  return (
    <>
      <Edit saveButtonProps={saveButtonProps}>
        <ContactWarnings warnings={product?.contact_warnings} />
        <Form
          {...formProps}
          layout="vertical"
          onFinish={(values) => formProps.onFinish?.(normalizeProduct(values))}
        >
          <ProductFields supplierId={product?.supplier.id} />
        </Form>
      </Edit>
      {productId ? <ProductImages id={productId} /> : null}
    </>
  );
}

const PREVIEW_W = 120;
const PREVIEW_H = 147; // пресет `card` ≈ 9:11 (180×220, §5.4)

function ProductImageTile({
  image,
  handle,
  index,
  onDelete,
}: {
  image: AdminProductImage;
  handle: ReactNode;
  index: number;
  onDelete: () => Promise<unknown>;
}) {
  return (
    <Card size="small" styles={{ body: { padding: 8 } }}>
      <Flex vertical gap={6} align="center" style={{ width: PREVIEW_W }}>
        {image.status === 'ready' ? (
          <ImagePreview sources={image.preview} width={PREVIEW_W} height={PREVIEW_H} />
        ) : (
          <Flex
            vertical
            align="center"
            justify="center"
            gap={4}
            style={{ width: PREVIEW_W, height: PREVIEW_H, textAlign: 'center' }}
          >
            {image.status === 'pending' ? (
              <Tag icon={<SyncOutlined spin />} color="processing">
                Обработка
              </Tag>
            ) : (
              <>
                <Tag color="error">Ошибка</Tag>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {image.error ?? 'Файл не обработан — загрузите заново'}
                </Typography.Text>
              </>
            )}
          </Flex>
        )}
        <Flex justify="space-between" align="center" style={{ width: '100%' }}>
          {handle}
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {index === 0 ? 'обложка' : `#${index + 1}`}
          </Typography.Text>
          <Popconfirm
            title="Удалить фото?"
            okText="Удалить"
            cancelText="Отмена"
            // Ошибку показало уведомление useAdminAction; иначе antd сделает её необработанной.
            onConfirm={() => onDelete().catch(() => undefined)}
          >
            <Button
              type="text"
              size="small"
              danger
              icon={<DeleteOutlined />}
              aria-label="Удалить фото"
            />
          </Popconfirm>
        </Flex>
      </Flex>
    </Card>
  );
}

function ProductImages({ id }: { id: string }) {
  const { run } = useAdminAction();
  const media = useMediaRecord<AdminProduct>({
    resource: 'products',
    id,
    pending: (product) => product.images.some((image) => image.status === 'pending'),
  });
  const images = media.record?.images;
  const sorted = useMemo(
    () => [...(images ?? [])].sort((a, b) => a.sort_order - b.sort_order),
    [images],
  );
  const order = useOptimisticOrder(sorted, async (next) => {
    await run({ method: 'put', url: adminPaths.productImagesOrder(id), values: orderBody(next) });
    await media.refetch();
  });

  return (
    <Card title="Фото" size="small" style={{ marginTop: 16 }}>
      <Flex vertical gap={16}>
        <Typography.Text type="secondary">
          Первое фото — обложка в карточке. Порядок — перетаскиванием за ручку. Новые фото
          появляются после обработки (обычно несколько секунд).
        </Typography.Text>
        {sorted.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Фото пока нет" />
        ) : (
          <SortableList
            layout="grid"
            items={order.items}
            onReorder={order.reorder}
            disabled={order.saving}
            renderItem={(image, handle, index) => (
              <ProductImageTile
                image={image}
                handle={handle}
                index={index}
                onDelete={async () => {
                  await run({ method: 'delete', url: adminPaths.productImage(id, image.id) });
                  await media.refetch();
                }}
              />
            )}
          />
        )}
        <ImageUploader
          multiple
          height={240}
          note="JPEG, PNG, WebP или AVIF, до 20 МБ; размер и кадрирование — автоматически. HEIC с iPhone сначала сохраните как JPEG."
          onUploaded={async (uploadKey) => {
            await run({
              method: 'post',
              url: adminPaths.productImages(id),
              values: { upload_key: uploadKey },
              // Ошибку показывает ImageUploader («загружено, но не привязано»).
              notifyError: false,
            });
            await media.refetch();
          }}
        />
      </Flex>
    </Card>
  );
}
