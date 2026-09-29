import { DeleteOutlined, SyncOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Flex, Popconfirm, Tag, Typography } from 'antd';
import type { ReactNode } from 'react';
import { LazyImageUploader as ImageUploader } from './LazyImageUploader.tsx';

// Одна картинка записи: картинка подкатегории (`thumb`), плитки (`tile`), аватар поставщика
// (`supplier-*`). Загрузка → `PUT …/image|avatar` (202) → `images.process` → новая картинка.

export interface SingleImageCardProps {
  title: string;
  /** Превью текущей картинки (или заглушка). */
  preview: ReactNode;
  hasImage: boolean;
  hint?: ReactNode;
  /** Что будет без картинки — в подтверждении «Убрать». */
  deleteDescription?: string;
  processing: boolean;
  timedOut: boolean;
  onUploaded: (uploadKey: string) => Promise<unknown>;
  onDelete: () => Promise<unknown>;
  deleting?: boolean;
}

export function SingleImageCard({
  title,
  preview,
  hasImage,
  hint,
  deleteDescription = 'В Mini App будет показана заглушка.',
  processing,
  timedOut,
  onUploaded,
  onDelete,
  deleting = false,
}: SingleImageCardProps) {
  return (
    <Card
      title={title}
      size="small"
      style={{ marginTop: 16 }}
      extra={
        hasImage ? (
          <Popconfirm
            title="Убрать картинку?"
            description={deleteDescription}
            okText="Убрать"
            cancelText="Отмена"
            // Ошибку уже показало уведомление useAdminAction; отказ промиса antd пробросил бы
            // дальше как необработанный (ActionButton: `return Promise.reject(e)`).
            onConfirm={() => onDelete().catch(() => undefined)}
          >
            <Button danger size="small" icon={<DeleteOutlined />} loading={deleting}>
              Убрать
            </Button>
          </Popconfirm>
        ) : null
      }
    >
      <Flex gap={16} align="start" wrap>
        <Flex vertical gap={8} align="start">
          {preview}
          {processing ? (
            <Tag icon={<SyncOutlined spin />} color="processing">
              Обрабатывается
            </Tag>
          ) : null}
        </Flex>
        <Flex vertical gap={8} style={{ flex: '1 1 320px', minWidth: 280 }}>
          {hint ? <Typography.Text type="secondary">{hint}</Typography.Text> : null}
          {timedOut ? (
            <Alert
              type="warning"
              showIcon
              message="Картинка ещё не обработана"
              description="Обработка идёт дольше обычного. Обновите страницу позже; если картинка не появится — загрузите её ещё раз."
            />
          ) : null}
          <ImageUploader onUploaded={onUploaded} height={200} />
        </Flex>
      </Flex>
    </Card>
  );
}
