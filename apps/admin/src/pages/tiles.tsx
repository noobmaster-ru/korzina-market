import { EditOutlined } from '@ant-design/icons';
import { Create, DeleteButton, Edit, List, useForm } from '@refinedev/antd';
import { type HttpError, useList, useNavigation } from '@refinedev/core';
import type { AdminTile } from '@tema/contracts';
import {
  Button,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  Radio,
  Select,
  Space,
  Tag,
  Typography,
} from 'antd';
import { useMemo } from 'react';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { useCategoryTree } from '../api/use-category-tree.ts';
import { useMediaRecord } from '../api/use-media-record.ts';
import { ImagePreview } from '../components/ImagePreview.tsx';
import { SingleImageCard } from '../components/SingleImageCard.tsx';
import { SortableList, useOptimisticOrder } from '../components/SortableList.tsx';
import { type CategoryNode, rootCategoryOptions } from '../lib/categories.ts';
import { TILE_TARGET_LABEL } from '../lib/labels.ts';
import { orderBody } from '../lib/reorder.ts';

// Плитки (§9, §11): один упорядоченный набор на главную и каталог. Цель — корневая категория
// (плитка открывает экран с подкатегориями [9298], CatalogWriter принимает только корневую),
// «Акции» (`promo`) или «Поставщики» (`suppliers`). Картинка — пресет `tile` (5:6, §5.4); до
// бренд-ассетов заказчика — заглушка (§19 п. 25).

/** Цель плитки-категории в дереве; `child` — если плитка ведёт на подкатегорию (так быть не должно). */
function findTarget(
  targetId: string | null | undefined,
  tree: readonly CategoryNode[],
): { root: CategoryNode; child?: CategoryNode['children'][number] } | undefined {
  for (const root of tree) {
    if (root.id === targetId) {
      return { root };
    }
    const child = root.children.find((item) => item.id === targetId);
    if (child) {
      return { root, child };
    }
  }
  return undefined;
}

function targetText(tile: AdminTile, tree: readonly CategoryNode[]): string {
  if (tile.target_type !== 'category') {
    return TILE_TARGET_LABEL[tile.target_type];
  }
  const target = findTarget(tile.target_id, tree);
  if (!target) {
    return 'Категория (не найдена)';
  }
  return target.child
    ? `Категория «${target.root.title} / ${target.child.title}»`
    : `Категория «${target.root.title}»`;
}

export function TileList() {
  const { result, query } = useList<AdminTile>({
    resource: 'tiles',
    pagination: { mode: 'off' },
    sorters: [{ field: 'sort_order', order: 'asc' }],
  });
  const { tree } = useCategoryTree();
  const { edit } = useNavigation();
  const { run } = useAdminAction();
  const tiles = useOptimisticOrder(result.data, (next) =>
    run({
      method: 'put',
      url: adminPaths.order('tiles'),
      values: orderBody(next),
      invalidate: { resource: 'tiles' },
    }),
  );

  return (
    <List>
      <Typography.Paragraph type="secondary">
        Один набор плиток для главной и каталога. Порядок — перетаскиванием за ручку.
      </Typography.Paragraph>
      {!query.isLoading && result.data.length === 0 ? (
        <Empty description="Плиток пока нет" />
      ) : null}
      <SortableList
        items={tiles.items}
        onReorder={tiles.reorder}
        disabled={tiles.saving}
        renderItem={(tile, handle) => (
          <Card size="small">
            <Flex align="center" justify="space-between" gap={12}>
              <Space>
                {handle}
                <ImagePreview sources={tile.image} width={50} height={60} />
                <Flex vertical>
                  <Typography.Text strong>{tile.title}</Typography.Text>
                  <Typography.Text type="secondary">{targetText(tile, tree)}</Typography.Text>
                </Flex>
                {tile.image ? null : <Tag>без картинки</Tag>}
                {tile.target_type === 'category' && findTarget(tile.target_id, tree)?.child ? (
                  <Tag color="warning">нужна корневая категория</Tag>
                ) : null}
              </Space>
              <Space size={4}>
                <Button
                  size="small"
                  icon={<EditOutlined />}
                  aria-label="Изменить"
                  onClick={() => edit('tiles', tile.id)}
                />
                <DeleteButton
                  size="small"
                  hideText
                  resource="tiles"
                  recordItemId={tile.id}
                  confirmTitle="Удалить плитку?"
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

interface TileFormValues {
  title: string;
  target_type: AdminTile['target_type'];
  target_id?: string | null;
}

/** `target_id` задаётся только для категории (`adminTileCreateSchema`), иначе — `null`. */
function normalizeTarget(values: TileFormValues): TileFormValues {
  return {
    ...values,
    target_id: values.target_type === 'category' ? (values.target_id ?? null) : null,
  };
}

function TileFields() {
  const { tree } = useCategoryTree();
  const targetType = Form.useWatch<TileFormValues['target_type'] | undefined>('target_type');
  const targetId = Form.useWatch<string | null | undefined>('target_id');
  const options = useMemo(() => {
    const roots: { value: string; label: string; disabled?: boolean }[] = rootCategoryOptions(tree);
    // Плитка, которая уже ведёт на подкатегорию (категорию перенесли под другую), — показываем
    // её цель, но выбрать заново можно только корневую.
    const target = findTarget(targetId, tree);
    if (target?.child) {
      roots.push({
        value: target.child.id,
        label: `${target.root.title} / ${target.child.title} — подкатегория, выберите корневую`,
        disabled: true,
      });
    }
    return roots;
  }, [tree, targetId]);
  return (
    <>
      <Form.Item
        name="title"
        label="Подпись"
        rules={[{ required: true, whitespace: true, message: 'Введите подпись' }]}
      >
        <Input maxLength={200} />
      </Form.Item>
      <Form.Item name="target_type" label="Куда ведёт" rules={[{ required: true }]}>
        <Radio.Group
          optionType="button"
          options={(['category', 'promo', 'suppliers'] as const).map((value) => ({
            value,
            label: TILE_TARGET_LABEL[value],
          }))}
        />
      </Form.Item>
      {targetType === 'category' ? (
        <Form.Item
          name="target_id"
          label="Категория"
          rules={[
            { required: true, message: 'Выберите категорию' },
            {
              validator: (_, value: string | null | undefined) =>
                findTarget(value, tree)?.child
                  ? Promise.reject(new Error('Выберите корневую категорию'))
                  : Promise.resolve(),
            },
          ]}
          extra="Только корневая: плитка открывает экран категории с подкатегориями."
        >
          <Select options={options} showSearch optionFilterProp="label" placeholder="Категория" />
        </Form.Item>
      ) : null}
    </>
  );
}

// Отправка — через formProps.onFinish: у Refine он с `.catch`, и отказ сохранения (уведомление
// и ошибки полей уже показаны) не уходит в unhandledrejection, в отличие от onFinish из useForm.
export function TileCreate() {
  const { formProps, saveButtonProps } = useForm<AdminTile, HttpError, TileFormValues>({
    redirect: 'edit',
  });
  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        initialValues={{ target_type: 'category' }}
        onFinish={(values) => formProps.onFinish?.(normalizeTarget(values))}
      >
        <TileFields />
      </Form>
    </Create>
  );
}

export function TileEdit() {
  const { formProps, saveButtonProps, id } = useForm<AdminTile, HttpError, TileFormValues>({
    redirect: false,
  });
  const tileId = id === undefined ? undefined : String(id);
  return (
    <>
      <Edit saveButtonProps={saveButtonProps}>
        <Form
          {...formProps}
          layout="vertical"
          onFinish={(values) => formProps.onFinish?.(normalizeTarget(values))}
        >
          <TileFields />
        </Form>
      </Edit>
      {tileId ? <TileImage id={tileId} /> : null}
    </>
  );
}

function TileImage({ id }: { id: string }) {
  const { run, isPending } = useAdminAction();
  const media = useMediaRecord<AdminTile>({
    resource: 'tiles',
    id,
    imageOf: (tile) => tile.image?.webp.x2 ?? null,
    revisionOf: (tile) => tile.updated_at,
    pending: (tile) => tile.image_pending,
  });
  const tile = media.record;
  if (!tile) {
    return null;
  }
  return (
    <SingleImageCard
      title="Картинка плитки"
      hint="Подойдёт любое фото JPEG, PNG, WebP или AVIF до 20 МБ — обрежем и уменьшим сами. На плитке — пропорции 5:6 (на главной 118,7×142). Без картинки — заглушка до бренд-ассетов."
      preview={<ImagePreview sources={tile.image} width={100} height={120} />}
      hasImage={tile.image !== null}
      processing={media.processing}
      timedOut={media.timedOut}
      deleting={isPending}
      onUploaded={async (uploadKey) => {
        await run({
          method: 'put',
          url: adminPaths.tileImage(id),
          values: { upload_key: uploadKey },
          // Ошибку показывает ImageUploader («загружено, но не привязано»).
          notifyError: false,
        });
        media.awaitChange();
      }}
      onDelete={async () => {
        await run({ method: 'delete', url: adminPaths.tileImage(id) });
        await media.refetch();
      }}
    />
  );
}
