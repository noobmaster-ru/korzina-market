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
  Space,
  Tag,
  TreeSelect,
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
import { type CategoryNode, categoryTreeOptions } from '../lib/categories.ts';
import { TILE_TARGET_LABEL } from '../lib/labels.ts';
import { orderBody } from '../lib/reorder.ts';

// Плитки (§9, §11): один упорядоченный набор на главную и каталог. Цель — категория, «Акции»
// (`promo`) или «Поставщики» (`suppliers`). Картинка — пресет `tile` (5:6, §5.4); до
// бренд-ассетов заказчика — заглушка (§19 п. 25).

function targetText(tile: AdminTile, tree: readonly CategoryNode[]): string {
  if (tile.target_type !== 'category') {
    return TILE_TARGET_LABEL[tile.target_type];
  }
  for (const root of tree) {
    if (root.id === tile.target_id) {
      return `Категория «${root.title}»`;
    }
    const child = root.children.find((item) => item.id === tile.target_id);
    if (child) {
      return `Категория «${root.title} / ${child.title}»`;
    }
  }
  return 'Категория (не найдена)';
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
  const treeData = useMemo(() => categoryTreeOptions(tree), [tree]);
  const targetType = Form.useWatch<TileFormValues['target_type'] | undefined>('target_type');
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
          rules={[{ required: true, message: 'Выберите категорию' }]}
        >
          <TreeSelect
            treeData={treeData}
            showSearch
            treeNodeFilterProp="title"
            treeDefaultExpandAll
            placeholder="Категория"
          />
        </Form.Item>
      ) : null}
    </>
  );
}

export function TileCreate() {
  const { formProps, saveButtonProps, onFinish } = useForm<AdminTile, HttpError, TileFormValues>({
    redirect: 'edit',
  });
  return (
    <Create saveButtonProps={saveButtonProps}>
      <Form
        {...formProps}
        layout="vertical"
        initialValues={{ target_type: 'category' }}
        onFinish={(values) => onFinish(normalizeTarget(values))}
      >
        <TileFields />
      </Form>
    </Create>
  );
}

export function TileEdit() {
  const { formProps, saveButtonProps, onFinish, id } = useForm<
    AdminTile,
    HttpError,
    TileFormValues
  >({ redirect: false });
  const tileId = id === undefined ? undefined : String(id);
  return (
    <>
      <Edit saveButtonProps={saveButtonProps}>
        <Form
          {...formProps}
          layout="vertical"
          onFinish={(values) => onFinish(normalizeTarget(values))}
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
  });
  const tile = media.record;
  if (!tile) {
    return null;
  }
  return (
    <SingleImageCard
      title="Картинка плитки"
      hint="Пропорции 5:6 (на главной — 118,7×142). Без картинки — заглушка до бренд-ассетов."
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
