import { HolderOutlined } from '@ant-design/icons';
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Button } from 'antd';
import { type CSSProperties, type ReactNode, useEffect, useState } from 'react';
import { type Identified, reorderById } from '../lib/reorder.ts';

// Список с порядком перетаскиванием (§11, dnd-kit): за ручку мышью или с клавиатуры
// (Tab на ручку, пробел, стрелки, пробел). Сам список только показывает порядок и сообщает
// новый — сохраняет родитель (`useOptimisticOrder`).

export interface SortableListProps<T extends Identified> {
  items: readonly T[];
  onReorder: (next: T[]) => void;
  renderItem: (item: T, handle: ReactNode, index: number) => ReactNode;
  /** `grid` — плитки (фото товара), иначе — вертикальный список. */
  layout?: 'vertical' | 'grid';
  disabled?: boolean;
}

const listStyle: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8 };
const gridStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 12 };

export function SortableList<T extends Identified>({
  items,
  onReorder,
  renderItem,
  layout = 'vertical',
  disabled = false,
}: SortableListProps<T>) {
  const sensors = useSensors(
    // Перетаскивание начинается после сдвига на 4 px: клик по кнопкам в строке не ломается.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragEnd(event: DragEndEvent) {
    const next = reorderById(items, String(event.active.id), event.over && String(event.over.id));
    if (next) {
      onReorder(next);
    }
  }

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext
        items={items.map((item) => item.id)}
        strategy={layout === 'grid' ? rectSortingStrategy : verticalListSortingStrategy}
        disabled={disabled}
      >
        <div style={layout === 'grid' ? gridStyle : listStyle}>
          {items.map((item, index) => (
            <SortableItem key={item.id} id={item.id} disabled={disabled}>
              {(handle) => renderItem(item, handle, index)}
            </SortableItem>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}

function SortableItem({
  id,
  disabled,
  children,
}: {
  id: string;
  disabled: boolean;
  children: (handle: ReactNode) => ReactNode;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
    position: 'relative',
    zIndex: isDragging ? 1 : undefined,
  };

  const handle = (
    <Button
      ref={setActivatorNodeRef}
      type="text"
      size="small"
      icon={<HolderOutlined />}
      aria-label="Перетащить"
      title="Перетащите, чтобы изменить порядок"
      disabled={disabled}
      style={{ cursor: disabled ? 'not-allowed' : 'grab', touchAction: 'none' }}
      {...attributes}
      {...listeners}
    />
  );

  return (
    <div ref={setNodeRef} style={style}>
      {children(handle)}
    </div>
  );
}

/**
 * Оптимистичный порядок: после перетаскивания список сразу показывает новый порядок, пока
 * сервер сохраняет. Ошибка — возврат к порядку сервера (уведомление покажет useAdminAction).
 * Новые данные сервера (после перечитывания) заменяют локальный порядок.
 */
export function useOptimisticOrder<T extends Identified>(
  items: readonly T[],
  save: (next: T[]) => Promise<unknown>,
): { items: readonly T[]; reorder: (next: T[]) => void; saving: boolean } {
  const [local, setLocal] = useState<T[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    // Пришли свежие данные сервера — локальный порядок больше не нужен.
    setLocal(null);
  }, [items]);

  function reorder(next: T[]) {
    setLocal(next);
    setSaving(true);
    save(next)
      .catch(() => setLocal(null))
      .finally(() => setSaving(false));
  }

  return { items: local ?? items, reorder, saving };
}
