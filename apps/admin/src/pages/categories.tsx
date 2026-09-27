import { EditOutlined, PlusOutlined } from '@ant-design/icons';
import { Create, DeleteButton, Edit, List, useForm } from '@refinedev/antd';
import { type HttpError, useGo, useList, useNavigation } from '@refinedev/core';
import type { AdminCategory, AdminTile } from '@tema/contracts';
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
import { type ReactNode, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { deleteErrorNotification } from '../api/delete-error.ts';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { useCategoryTree } from '../api/use-category-tree.ts';
import { useMediaRecord } from '../api/use-media-record.ts';
import { ImagePreview } from '../components/ImagePreview.tsx';
import { SingleImageCard } from '../components/SingleImageCard.tsx';
import { SortableList, useOptimisticOrder } from '../components/SortableList.tsx';
import {
  type CategoryNode,
  categoryDeleteBlockers,
  rootCategoryOptions,
} from '../lib/categories.ts';
import { orderBody } from '../lib/reorder.ts';

// Категории (§9, §11): дерево в 2 уровня, порядок перетаскиванием внутри родителя
// (`PUT /categories/order {parent_id, ids}`). Перенос в другого родителя — в форме.

/** Сколько плиток ведёт на категорию: такую API не удаляет (409), а цель плитки — корневая. */
type TileTargets = ReadonlyMap<string, number>;

function useTileTargets(): TileTargets {
  const { result } = useList<AdminTile>({ resource: 'tiles', pagination: { mode: 'off' } });
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const tile of result.data) {
      if (tile.target_type === 'category' && tile.target_id !== null) {
        counts.set(tile.target_id, (counts.get(tile.target_id) ?? 0) + 1);
      }
    }
    return counts;
  }, [result.data]);
}

export function CategoryList() {
  const { tree, isLoading } = useCategoryTree();
  const tileTargets = useTileTargets();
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
        renderItem={(root, handle) => (
          <RootCategoryCard root={root} handle={handle} tileTargets={tileTargets} />
        )}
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
  childCount = 0,
  tileCount,
}: {
  category: AdminCategory;
  childCount?: number;
  tileCount: number;
}) {
  const { edit } = useNavigation();
  // Удалить можно только пустую категорию без плиток (иначе API ответит 409).
  const blockers = categoryDeleteBlockers(category, childCount, tileCount);
  const deletable = blockers.length === 0;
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
        title={deletable ? undefined : `Нельзя удалить, сначала уберите: ${blockers.join(', ')}`}
        // Список мог устареть: 409 объясняем словами, а не общим «запись используется».
        errorNotification={deleteErrorNotification(
          'Категорию не удалось удалить',
          'Сначала уберите товары и подкатегории и поменяйте плитки, которые ведут на эту категорию (раздел «Плитки»).',
        )}
        confirmTitle="Удалить категорию?"
        confirmOkText="Удалить"
        confirmCancelText="Отмена"
      />
    </Space>
  );
}

function RootCategoryCard({
  root,
  handle,
  tileTargets,
}: {
  root: CategoryNode;
  handle: ReactNode;
  tileTargets: TileTargets;
}) {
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
      extra={
        <CategoryActions
          category={root}
          childCount={root.children.length}
          tileCount={tileTargets.get(root.id) ?? 0}
        />
      }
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
              <CategoryActions category={child} tileCount={tileTargets.get(child.id) ?? 0} />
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

function CategoryFields({
  tree,
  selfId,
  parentLocked = false,
}: {
  tree: readonly CategoryNode[];
  selfId?: string;
  /** На корневую ведёт плитка: цель плитки — только корневая (CatalogWriter, [9298]). */
  parentLocked?: boolean;
}) {
  const parentOptions = rootCategoryOptions(tree).filter((option) => option.value !== selfId);
  return (
    <>
      <Form.Item
        name="parent_id"
        label="Родитель"
        extra={
          parentLocked
            ? 'На категорию ведёт плитка — она остаётся корневой. Чтобы перенести её, сначала поменяйте цель плитки в разделе «Плитки».'
            : 'Пусто — корневая категория. Товары можно класть только в подкатегории.'
        }
      >
        <Select
          allowClear
          placeholder="Корневая категория"
          options={parentOptions}
          disabled={parentLocked}
        />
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

// Отправка — через formProps.onFinish: у Refine он с `.catch`, и отказ сохранения (уведомление
// и ошибки полей уже показаны) не уходит в unhandledrejection, в отличие от onFinish из useForm.
export function CategoryCreate() {
  const { tree } = useCategoryTree();
  const [params] = useSearchParams();
  const { formProps, saveButtonProps } = useForm<AdminCategory, HttpError, CategoryFormValues>({
    redirect: 'edit',
  });

  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        initialValues={{ parent_id: params.get('parent_id') ?? null, is_active: true }}
        onFinish={(values) => formProps.onFinish?.(withNullParent(values))}
      >
        <CategoryFields tree={tree} />
      </Form>
    </Create>
  );
}

export function CategoryEdit() {
  const { tree } = useCategoryTree();
  const tileTargets = useTileTargets();
  const { formProps, saveButtonProps, id } = useForm<AdminCategory, HttpError, CategoryFormValues>({
    redirect: false,
  });
  const categoryId = id === undefined ? undefined : String(id);
  const isRootWithTiles =
    categoryId !== undefined &&
    tree.some((root) => root.id === categoryId) &&
    (tileTargets.get(categoryId) ?? 0) > 0;

  return (
    <>
      <Edit saveButtonProps={saveButtonProps}>
        <Form
          {...formProps}
          layout="vertical"
          onFinish={(values) => formProps.onFinish?.(withNullParent(values))}
        >
          <CategoryFields tree={tree} selfId={categoryId} parentLocked={isRootWithTiles} />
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
    revisionOf: (category) => category.updated_at,
    pending: (category) => category.image_pending,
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
      hint="Подойдёт любое фото JPEG, PNG, WebP или AVIF до 20 МБ — обрежем и уменьшим сами. В списке подкатегорий показывается квадратом 64×64. Без картинки — заглушка."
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
          // Ошибку показывает ImageUploader («загружено, но не привязано»).
          notifyError: false,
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
