import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Create, DeleteButton, Edit, List, useForm } from '@refinedev/antd';
import { type HttpError, useGo, useNavigation } from '@refinedev/core';
import type { AdminCategory } from '@tema/contracts';
import {
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { useCategoryTree } from '../api/use-category-tree.ts';
import { useMediaRecord } from '../api/use-media-record.ts';
import { ImagePreview } from '../components/ImagePreview.tsx';
import { SingleImageCard } from '../components/SingleImageCard.tsx';
import { SortableList, useOptimisticOrder } from '../components/SortableList.tsx';
import { type CategoryNode, rootCategoryOptions } from '../lib/categories.ts';
import { orderBody } from '../lib/reorder.ts';

// Категории (§9, §11): дерево в 2 уровня, порядок перетаскиванием внутри родителя
// (`PUT /categories/order {parent_id, ids}`). Перенос в другого родителя — в форме.

export function CategoryList() {
  const { tree, isLoading } = useCategoryTree();
  const { run } = useAdminAction();
  const roots = useOptimisticOrder(tree, (next) =>
    run({
      method: 'put',
      url: adminPaths.order('categories'),
      values: { parent_id: null, ...orderBody(next) },
      invalidate: { resource: 'categories' },
    }),
  );

  return (
    <List>
      <Typography.Paragraph type="secondary">
        Корневые категории — плитки и фильтр поставщиков, в подкатегориях лежат товары. Порядок
        меняется перетаскиванием за ручку внутри своего уровня.
      </Typography.Paragraph>
      {!isLoading && tree.length === 0 ? <Empty description="Категорий пока нет" /> : null}
      <SortableList
        items={roots.items}
        onReorder={roots.reorder}
        disabled={roots.saving}
        renderItem={(root, handle) => <RootCategoryCard root={root} handle={handle} />}
      />
    </List>
  );
}

function CategoryTags({ category }: { category: AdminCategory }) {
  return (
    <>
      {category.is_active ? null : <Tag>выключена</Tag>}
      <Tag color={category.product_count > 0 ? 'blue' : 'default'}>
        товаров: {category.product_count}
      </Tag>
    </>
  );
}

function CategoryActions({
  category,
  hasChildren = false,
}: {
  category: AdminCategory;
  hasChildren?: boolean;
}) {
  const { edit } = useNavigation();
  // Удалить можно только пустую категорию (иначе API ответит 409).
  const deletable = category.product_count === 0 && !hasChildren;
  return (
    <Space size={4}>
      <Button
        size="small"
        icon={<EditOutlined />}
        aria-label="Изменить"
        onClick={() => edit('categories', category.id)}
      />
      <DeleteButton
        size="small"
        hideText
        recordItemId={category.id}
        resource="categories"
        disabled={!deletable}
        title={deletable ? undefined : 'Сначала уберите товары и подкатегории'}
        confirmTitle="Удалить категорию?"
        confirmOkText="Удалить"
        confirmCancelText="Отмена"
      />
    </Space>
  );
}

function RootCategoryCard({ root, handle }: { root: CategoryNode; handle: ReactNode }) {
  const { run } = useAdminAction();
  const go = useGo();
  const children = useOptimisticOrder(root.children, (next) =>
    run({
      method: 'put',
      url: adminPaths.order('categories'),
      values: { parent_id: root.id, ...orderBody(next) },
      invalidate: { resource: 'categories' },
    }),
  );

  return (
    <Card
      size="small"
      title={
        <Space>
          {handle}
          <Typography.Text strong>{root.title}</Typography.Text>
          <CategoryTags category={root} />
        </Space>
      }
      extra={<CategoryActions category={root} hasChildren={root.children.length > 0} />}
    >
      <Flex vertical gap={8} style={{ paddingInlineStart: 24 }}>
        <SortableList
          items={children.items}
          onReorder={children.reorder}
          disabled={children.saving}
          renderItem={(child, childHandle) => (
            <Flex align="center" justify="space-between" gap={8}>
              <Space>
                {childHandle}
                <ImagePreview sources={child.image} width={32} height={32} radius={4} />
                <Typography.Text>{child.title}</Typography.Text>
                <CategoryTags category={child} />
              </Space>
              <CategoryActions category={child} />
            </Flex>
          )}
        />
        <div>
          <Button
            type="dashed"
            size="small"
            icon={<PlusOutlined />}
            onClick={() =>
              go({
                to: { resource: 'categories', action: 'create' },
                query: { parent_id: root.id },
              })
            }
          >
            Подкатегория
          </Button>
        </div>
      </Flex>
    </Card>
  );
}

interface CategoryFormValues {
  parent_id?: string | null;
  title: string;
  is_active: boolean;
}

function CategoryFields({ tree, selfId }: { tree: readonly CategoryNode[]; selfId?: string }) {
  const parentOptions = rootCategoryOptions(tree).filter((option) => option.value !== selfId);
  return (
    <>
      <Form.Item
        name="parent_id"
        label="Родитель"
        extra="Пусто — корневая категория. Товары можно класть только в подкатегории."
      >
        <Select allowClear placeholder="Корневая категория" options={parentOptions} />
      </Form.Item>
      <Form.Item
        name="title"
        label="Название"
        rules={[{ required: true, whitespace: true, message: 'Введите название' }]}
      >
        <Input maxLength={200} />
      </Form.Item>
      <Form.Item
        name="is_active"
        label="Показывать в Mini App"
        valuePropName="checked"
        extra="Выключенная категория и её товары не видны покупателям."
      >
        <Switch />
      </Form.Item>
    </>
  );
}

/** `parent_id` из очищенного Select — `undefined`; в API корневая — `null`. */
function withNullParent(values: CategoryFormValues): CategoryFormValues {
  return { ...values, parent_id: values.parent_id ?? null };
}

export function CategoryCreate() {
  const { tree } = useCategoryTree();
  const [params] = useSearchParams();
  const { formProps, saveButtonProps, onFinish } = useForm<
    AdminCategory,
    HttpError,
    CategoryFormValues
  >({ redirect: 'edit' });

  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        initialValues={{ parent_id: params.get('parent_id') ?? null, is_active: true }}
        onFinish={(values) => onFinish(withNullParent(values))}
      >
        <CategoryFields tree={tree} />
      </Form>
    </Create>
  );
}

export function CategoryEdit() {
  const { tree } = useCategoryTree();
  const { formProps, saveButtonProps, onFinish, id } = useForm<
    AdminCategory,
    HttpError,
    CategoryFormValues
  >({ redirect: false });
  const categoryId = id === undefined ? undefined : String(id);

  return (
    <>
      <Edit saveButtonProps={saveButtonProps}>
        <Form
          {...formProps}
          layout="vertical"
          onFinish={(values) => onFinish(withNullParent(values))}
        >
          <CategoryFields tree={tree} selfId={categoryId} />
        </Form>
      </Edit>
      {categoryId ? <CategoryImage id={categoryId} /> : null}
    </>
  );
}

function CategoryImage({ id }: { id: string }) {
  const { run, isPending } = useAdminAction();
  const media = useMediaRecord<AdminCategory>({
    resource: 'categories',
    id,
    imageOf: (category) => category.image?.webp.x2 ?? null,
  });
  const category = media.record;
  if (!category) {
    return null;
  }
  if (category.parent_id === null) {
    return (
      <Typography.Paragraph type="secondary" style={{ marginTop: 16 }}>
        У корневой категории своей картинки нет: на главной и в каталоге её показывает плитка
        (раздел «Плитки»). Миниатюры — у подкатегорий.
      </Typography.Paragraph>
    );
  }
  return (
    <SingleImageCard
      title="Миниатюра подкатегории"
      hint="Квадрат, показывается 64×64 в списке подкатегорий. Без картинки — заглушка."
      preview={<ImagePreview sources={category.image} width={64} height={64} />}
      hasImage={category.image !== null}
      processing={media.processing}
      timedOut={media.timedOut}
      deleting={isPending}
      onUploaded={async (uploadKey) => {
        await run({
          method: 'put',
          url: adminPaths.categoryImage(id),
          values: { upload_key: uploadKey },
        });
        media.awaitChange();
      }}
      onDelete={async () => {
        await run({ method: 'delete', url: adminPaths.categoryImage(id) });
        await media.refetch();
      }}
    />
  );
}
