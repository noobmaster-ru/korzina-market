import { type BaseKey, type BaseRecord, useOne } from '@refinedev/core';
import { useCallback, useEffect, useState } from 'react';
import type { ResourceName } from './resources.ts';

// Запись для блока картинок на странице редактирования. Отдельный запрос (`meta.view`), а не
// запрос формы: форма Refine сбрасывает поля при каждом новом ответе (`form.resetFields`), и
// опрос обработки фото стёр бы несохранённые правки модератора. Сохранение формы перечитывает
// и этот запрос (Refine инвалидирует detail по префиксу ключа).
//
// Картинка обрабатывается в фоне (`images.process`, §10): после привязки (202) запись
// перечитывается раз в POLL_MS, пока картинка не сменится (или не пройдёт WAIT_LIMIT_MS);
// у товара — пока есть фото в статусе `pending`.

const POLL_MS = 2_000;
const WAIT_LIMIT_MS = 90_000;

export interface MediaRecordOptions<T> {
  resource: ResourceName;
  id: BaseKey | undefined;
  /** Отпечаток текущей картинки (URL пресета) — по его смене видно, что обработка закончилась. */
  imageOf?: (record: T) => string | null;
  /** Есть ли картинки в обработке (фото товара `pending`). */
  pending?: (record: T) => boolean;
}

export interface MediaRecord<T> {
  record: T | undefined;
  isLoading: boolean;
  /** Вызвать после привязки загрузки: ждать новую картинку. */
  awaitChange: () => void;
  /** Ждём обработку (для индикатора). */
  processing: boolean;
  /** Картинка так и не сменилась за WAIT_LIMIT_MS — обработка упала или очередь стоит. */
  timedOut: boolean;
  refetch: () => Promise<unknown>;
}

export function useMediaRecord<T extends BaseRecord>(
  options: MediaRecordOptions<T>,
): MediaRecord<T> {
  const { resource, id, imageOf, pending } = options;
  // Отпечаток картинки на момент привязки; `undefined` — ничего не ждём.
  const [waitFrom, setWaitFrom] = useState<{ image: string | null; at: number } | undefined>();
  const [timedOut, setTimedOut] = useState(false);

  const { result: record, query } = useOne<T>({
    resource,
    id,
    meta: { view: 'media' },
    queryOptions: {
      enabled: id !== undefined,
      refetchInterval: (current) => {
        const data = current.state.data?.data;
        const hasPending = data !== undefined && pending?.(data) === true;
        return hasPending || waitFrom !== undefined ? POLL_MS : false;
      },
    },
    // Ошибки опроса не засыпают экран уведомлениями: форма рядом покажет свои.
    errorNotification: false,
  });

  const image = record && imageOf ? imageOf(record) : null;

  useEffect(() => {
    if (waitFrom !== undefined && image !== waitFrom.image) {
      setWaitFrom(undefined);
    }
  }, [image, waitFrom]);

  useEffect(() => {
    if (waitFrom === undefined) {
      return;
    }
    const timer = setTimeout(
      () => {
        setWaitFrom(undefined);
        setTimedOut(true);
      },
      Math.max(0, waitFrom.at + WAIT_LIMIT_MS - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [waitFrom]);

  const awaitChange = useCallback(() => {
    setTimedOut(false);
    setWaitFrom({ image, at: Date.now() });
    void query.refetch();
  }, [image, query]);

  const hasPending = record !== undefined && pending?.(record) === true;

  return {
    record,
    isLoading: query.isLoading,
    awaitChange,
    processing: waitFrom !== undefined || hasPending,
    timedOut,
    refetch: query.refetch,
  };
}
