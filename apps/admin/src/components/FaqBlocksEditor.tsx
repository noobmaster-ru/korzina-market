import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  DeleteOutlined,
  PlusOutlined,
} from '@ant-design/icons';
import { Button, Card, Flex, Input, Segmented, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import {
  convertBlock,
  emptyBlock,
  FAQ_BLOCKS_MAX,
  type FaqBlock,
  type FaqBlockType,
} from '../lib/faq-blocks.ts';
import { moveItem } from '../lib/reorder.ts';

// Редактор ответа FAQ (§11): абзацы и маркированные списки [9306–9313]. Управляемый компонент
// для Form.Item: `value` — блоки `faqAnswerBlockSchema`, пока модератор печатает, в них могут
// быть пустые строки; чистит их `normalizeBlocks` при отправке формы.

interface KeyedBlock {
  key: number;
  block: FaqBlock;
}

export interface FaqBlocksEditorProps {
  value?: FaqBlock[];
  onChange?: (value: FaqBlock[]) => void;
  disabled?: boolean;
}

const TYPE_OPTIONS: { value: FaqBlockType; label: string }[] = [
  { value: 'paragraph', label: 'Абзац' },
  { value: 'bullets', label: 'Список' },
];

export function FaqBlocksEditor({ value, onChange, disabled = false }: FaqBlocksEditorProps) {
  const nextKey = useRef(0);
  const withKeys = (blocks: readonly FaqBlock[]): KeyedBlock[] =>
    blocks.map((block) => ({ key: nextKey.current++, block }));

  const [blocks, setBlocks] = useState<KeyedBlock[]>(() => withKeys(value ?? []));
  // Что компонент сам отдал в форму: такое `value` обратно не пересобираем (ключи строк
  // сохраняются, фокус не прыгает). Иное `value` — форма загрузила запись или сбросилась.
  const emitted = useRef<FaqBlock[] | undefined>(value);

  useEffect(() => {
    if (value !== emitted.current) {
      emitted.current = value;
      setBlocks(withKeys(value ?? []));
    }
  }, [value]);

  function commit(next: KeyedBlock[]) {
    setBlocks(next);
    const plain = next.map((item) => item.block);
    emitted.current = plain;
    onChange?.(plain);
  }

  function replace(index: number, block: FaqBlock) {
    commit(blocks.map((item, i) => (i === index ? { ...item, block } : item)));
  }

  function add(type: FaqBlockType) {
    commit([...blocks, { key: nextKey.current++, block: emptyBlock(type) }]);
  }

  return (
    <Flex vertical gap={8}>
      {blocks.map((item, index) => (
        <Card
          key={item.key}
          size="small"
          title={
            <Segmented
              size="small"
              options={TYPE_OPTIONS}
              value={item.block.type}
              disabled={disabled}
              onChange={(type) => replace(index, convertBlock(item.block, type))}
            />
          }
          extra={
            <Space size={0}>
              <Button
                type="text"
                size="small"
                icon={<ArrowUpOutlined />}
                aria-label="Выше"
                disabled={disabled || index === 0}
                onClick={() => commit(moveItem(blocks, index, index - 1))}
              />
              <Button
                type="text"
                size="small"
                icon={<ArrowDownOutlined />}
                aria-label="Ниже"
                disabled={disabled || index === blocks.length - 1}
                onClick={() => commit(moveItem(blocks, index, index + 1))}
              />
              <Button
                type="text"
                size="small"
                danger
                icon={<DeleteOutlined />}
                aria-label="Удалить блок"
                disabled={disabled}
                onClick={() => commit(blocks.filter((_, i) => i !== index))}
              />
            </Space>
          }
        >
          {item.block.type === 'paragraph' ? (
            <Input.TextArea
              value={item.block.text}
              disabled={disabled}
              autoSize={{ minRows: 2, maxRows: 12 }}
              placeholder="Текст абзаца"
              aria-label={`Абзац ${index + 1}`}
              onChange={(event) => replace(index, { type: 'paragraph', text: event.target.value })}
            />
          ) : (
            <BulletsEditor
              items={item.block.items}
              disabled={disabled}
              blockIndex={index}
              onChange={(items) => replace(index, { type: 'bullets', items })}
            />
          )}
        </Card>
      ))}
      <Space wrap>
        <Button
          icon={<PlusOutlined />}
          disabled={disabled || blocks.length >= FAQ_BLOCKS_MAX}
          onClick={() => add('paragraph')}
        >
          Абзац
        </Button>
        <Button
          icon={<PlusOutlined />}
          disabled={disabled || blocks.length >= FAQ_BLOCKS_MAX}
          onClick={() => add('bullets')}
        >
          Список
        </Button>
      </Space>
    </Flex>
  );
}

function BulletsEditor({
  items,
  disabled,
  blockIndex,
  onChange,
}: {
  items: readonly string[];
  disabled: boolean;
  blockIndex: number;
  onChange: (items: string[]) => void;
}) {
  return (
    <Flex vertical gap={6}>
      {items.map((text, index) => (
        // Пункты без собственных id: порядок меняется только кнопками, индекс — стабильный ключ.
        <Flex key={index} gap={6} align="start">
          <Typography.Text type="secondary" style={{ lineHeight: '32px' }}>
            •
          </Typography.Text>
          <Input.TextArea
            value={text}
            disabled={disabled}
            autoSize={{ minRows: 1, maxRows: 6 }}
            placeholder="Пункт списка"
            aria-label={`Блок ${blockIndex + 1}, пункт ${index + 1}`}
            onChange={(event) =>
              onChange(items.map((item, i) => (i === index ? event.target.value : item)))
            }
          />
          <Button
            type="text"
            size="small"
            icon={<ArrowUpOutlined />}
            aria-label="Пункт выше"
            disabled={disabled || index === 0}
            onClick={() => onChange(moveItem(items, index, index - 1))}
          />
          <Button
            type="text"
            size="small"
            danger
            icon={<DeleteOutlined />}
            aria-label="Удалить пункт"
            disabled={disabled || items.length === 1}
            onClick={() => onChange(items.filter((_, i) => i !== index))}
          />
        </Flex>
      ))}
      <div>
        <Button
          type="dashed"
          size="small"
          icon={<PlusOutlined />}
          disabled={disabled}
          onClick={() => onChange([...items, ''])}
        >
          Пункт
        </Button>
      </div>
    </Flex>
  );
}

/** Как ответ увидит пользователь Mini App — без стилей Mini App, только структура. */
export function FaqBlocksPreview({ blocks }: { blocks: readonly FaqBlock[] }) {
  return (
    <div>
      {blocks.map((block, index) =>
        block.type === 'paragraph' ? (
          <Typography.Paragraph key={index} style={{ whiteSpace: 'pre-line' }}>
            {block.text}
          </Typography.Paragraph>
        ) : (
          <ul key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{item}</li>
            ))}
          </ul>
        ),
      )}
    </div>
  );
}
