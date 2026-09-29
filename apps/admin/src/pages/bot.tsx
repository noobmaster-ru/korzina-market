import { UndoOutlined } from '@ant-design/icons';
import { useCustom } from '@refinedev/core';
import type { AdminBotBanner, AdminBotText } from '@tema/contracts';
import {
  Alert,
  Button,
  Card,
  Empty,
  Flex,
  Input,
  Popconfirm,
  Space,
  Spin,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { AdminApiError } from '../api/http.ts';
import { adminPaths } from '../api/resources.ts';
import { useAdminAction } from '../api/use-admin-action.ts';
import { ImagePreview } from '../components/ImagePreview.tsx';
import { SingleImageCard } from '../components/SingleImageCard.tsx';
import { formatDateTime } from '../lib/labels.ts';

// Тексты и баннеры бота (PLAN §7.1, §11, §12.8; этап 4.2). Список, лимиты и плейсхолдеры отдаёт
// admin API из реестра @tema/telegram; проверку (разметка Telegram, плейсхолдеры, длина) делает
// сервер — ошибка приходит в поле `body` и показывается под текстом. Роли — как у FAQ.

const GROUPS = [
  {
    key: 'messages',
    label: 'Сообщения',
    hint: 'Разметка — HTML Telegram: <b>, <i>, <u>, <s>, <a href="…">, <blockquote>, <code>. Символы <, > и & вне тегов пишутся как &lt; &gt; &amp;.',
  },
  { key: 'buttons', label: 'Кнопки', hint: 'Подписи кнопок под сообщениями — одной строкой.' },
  {
    key: 'profile',
    label: 'Профиль бота',
    hint: 'Описание бота, кнопка меню и подписи команд.',
  },
] as const;

/** Превью баннера в админке: высота 120, ширина — по пропорциям слота. */
const BANNER_PREVIEW = { '1:1': { width: 120, height: 120 }, '16:9': { width: 213, height: 120 } };
const BANNER_SIZE = { '1:1': '1080×1080', '16:9': '1280×720' };
const POLL_MS = 2_000;

export function BotPage() {
  const texts = useCustom<{ items: AdminBotText[] }>({
    url: adminPaths.botTexts,
    method: 'get',
  });
  const items = texts.result.data?.items ?? [];

  return (
    <div>
      <Typography.Title level={3} style={{ marginTop: 0 }}>
        Бот
      </Typography.Title>
      <Typography.Paragraph type="secondary">
        Тексты сообщений, кнопок и профиля бота. Пока текст не меняли, действует текст по умолчанию;
        «Сбросить» возвращает его. Контакт поддержки для {'{SUPPORT}'} — в «Настройках».
      </Typography.Paragraph>
      <Spin spinning={texts.query.isLoading}>
        <Tabs
          items={[
            ...GROUPS.map((group) => ({
              key: group.key,
              label: group.label,
              children: (
                <Flex vertical gap={16}>
                  <Typography.Text type="secondary">{group.hint}</Typography.Text>
                  {items
                    .filter((item) => item.group === group.key)
                    .map((item) => (
                      <BotTextCard
                        key={item.key}
                        item={item}
                        onChange={() => texts.query.refetch()}
                      />
                    ))}
                </Flex>
              ),
            })),
            { key: 'banners', label: 'Баннеры', children: <BotBanners /> },
          ]}
        />
      </Spin>
    </div>
  );
}

export function BotTextCard({ item, onChange }: { item: AdminBotText; onChange: () => unknown }) {
  const [value, setValue] = useState(item.body);
  const [error, setError] = useState<string>();
  const { run, isPending } = useAdminAction();
  // Новый текст с сервера (сохранение, сброс) заменяет черновик.
  useEffect(() => {
    setValue(item.body);
    setError(undefined);
  }, [item.body]);

  const save = async () => {
    setError(undefined);
    try {
      await run({
        method: 'put',
        url: adminPaths.botText(item.key),
        values: { body: value },
        successMessage: 'Текст сохранён',
        notifyError: false,
      });
      await onChange();
    } catch (cause) {
      setError(
        cause instanceof AdminApiError && cause.errors?.body !== undefined
          ? cause.errors.body
          : cause instanceof Error
            ? cause.message
            : 'Не удалось сохранить',
      );
    }
  };
  const reset = async () => {
    await run({
      method: 'delete',
      url: adminPaths.botText(item.key),
      successMessage: 'Текст по умолчанию восстановлен',
    });
    await onChange();
  };

  return (
    <Card
      size="small"
      title={<Typography.Text strong>{item.title}</Typography.Text>}
      extra={
        <Space>
          {item.is_default ? (
            <Tag>по умолчанию</Tag>
          ) : (
            <Tag color="blue">изменён {item.updated_at ? formatDateTime(item.updated_at) : ''}</Tag>
          )}
          <Typography.Text type="secondary" code>
            {item.key}
          </Typography.Text>
        </Space>
      }
    >
      <Flex vertical gap={8}>
        {item.placeholders.length > 0 ? (
          <Space size={[4, 4]} wrap>
            <Typography.Text type="secondary">Подставляются:</Typography.Text>
            {item.placeholders.map((placeholder) => (
              <Tooltip key={placeholder.name} title={placeholder.description}>
                <Tag style={{ cursor: 'help' }}>{`{${placeholder.name}}`}</Tag>
              </Tooltip>
            ))}
          </Space>
        ) : null}
        {item.format === 'html' || item.group === 'profile' ? (
          <Input.TextArea
            value={value}
            onChange={(event) => setValue(event.target.value)}
            autoSize={{ minRows: 2, maxRows: 24 }}
            status={error ? 'error' : undefined}
            aria-label={item.title}
          />
        ) : (
          <Input
            value={value}
            onChange={(event) => setValue(event.target.value)}
            status={error ? 'error' : undefined}
            aria-label={item.title}
          />
        )}
        {error ? <Alert type="error" showIcon message={error} /> : null}
        <Flex justify="space-between" align="center" wrap gap={8}>
          <Typography.Text type="secondary">
            Лимит Telegram — {item.max_length} символов
            {item.format === 'html' ? ' без разметки' : ''}
            {item.banner ? '; с баннером это подпись к фото' : ''}.
          </Typography.Text>
          <Space>
            {item.is_default ? null : (
              <Popconfirm
                title="Вернуть текст по умолчанию?"
                okText="Вернуть"
                cancelText="Отмена"
                onConfirm={() => reset().catch(() => undefined)}
              >
                <Button icon={<UndoOutlined />} disabled={isPending}>
                  Сбросить
                </Button>
              </Popconfirm>
            )}
            <Button
              type="primary"
              onClick={() => void save()}
              loading={isPending}
              disabled={value === item.body}
            >
              Сохранить
            </Button>
          </Space>
        </Flex>
      </Flex>
    </Card>
  );
}

function BotBanners() {
  const banners = useCustom<{ items: AdminBotBanner[] }>({
    url: adminPaths.botBanners,
    method: 'get',
    queryOptions: {
      // Баннер обрабатывается в фоне (images.process): привязка сразу ставит признак ожидания,
      // перечитываем, пока он есть.
      refetchInterval: (query) =>
        query.state.data?.data.items.some((item) => item.image_pending) === true ? POLL_MS : false,
    },
    errorNotification: false,
  });
  const items = banners.result.data?.items ?? [];
  const { run, isPending } = useAdminAction();

  if (!banners.query.isLoading && items.length === 0) {
    return <Empty description="Слотов баннеров нет" />;
  }
  return (
    <Flex vertical gap={0}>
      <Typography.Text type="secondary">
        Пока баннер не загружен, сообщение уходит текстом. Картинку сохраняем как есть, до 2048 px
        по большей стороне; в Telegram она уходит после первой отправки по сохранённому id.
      </Typography.Text>
      {items.map((banner) => (
        <SingleImageCard
          key={banner.key}
          title={banner.title}
          hint={`Пропорции ${banner.aspect}, лучше ${BANNER_SIZE[banner.aspect]} px, JPEG или PNG.`}
          preview={
            <ImagePreview sources={banner.image} {...BANNER_PREVIEW[banner.aspect]} fit="contain" />
          }
          hasImage={banner.image !== null}
          deleteDescription="Сообщение будет уходить текстом, без фото."
          processing={banner.image_pending}
          timedOut={false}
          deleting={isPending}
          onUploaded={async (uploadKey) => {
            await run({
              method: 'put',
              url: adminPaths.botBannerImage(banner.key),
              values: { upload_key: uploadKey },
              notifyError: false,
            });
            await banners.query.refetch();
          }}
          onDelete={async () => {
            await run({ method: 'delete', url: adminPaths.botBannerImage(banner.key) });
            await banners.query.refetch();
          }}
        />
      ))}
    </Flex>
  );
}
