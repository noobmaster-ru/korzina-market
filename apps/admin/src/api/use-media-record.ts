import { type BaseKey, type BaseRecord, useOne } from '@refinedev/core';
import { useCallback, useEffect, useState } from 'react';
import type { ResourceName } from './resources.ts';

// Запись для блока картинок на странице редактирования. Отдельный запрос (`meta.view`), а не
// запрос формы: форма Refine сбрасывает поля при каждом новом ответе (`form.resetFields`), и
// опрос обработки фото стёр бы несохранённые правки модератора. Сохранение формы перечитывает
// и этот запрос (Refine инвалидирует detail по префиксу ключа).
//
// Картинка обрабатывается в фоне (`images.process`, §10): после привязки (202) запись
// перечитывается раз в POLL_MS, пока загрузка ждёт обработки (`pending`: у аватара, категории и
// плитки — `*_pending` из `*_upload_key`, у товара — фото в статусе `pending`), а без этого
// признака — пока картинка или ревизия записи (`updated_at`) не сменится. Дольше WAIT_LIMIT_MS —
// предупреждение `timedOut` (опрос при этом продолжается, пока загрузка ждёт обработки).
//
// Главный сигнал — признак ожидания: привязка (`PUT …/image|avatar`) сама пишет ожидаемую
// загрузку в строку (CatalogWriter, миграция 20260927100300), поэтому `updated_at` меняется уже
// при привязке, а worker снимает ожидание и после успеха, и после ошибки. Картинка и ревизия
// нужны, когда обработка кончилась раньше первого запроса после привязки: признака уже нет, а
// ключ обработанного файла — sha256 содержимого, и при повторной загрузке того же файла URL
// пресета прежний; тогда конец видно по `updated_at` (worker обновляет строку и при том же
// ключе: сбрасывает ожидание).

const POLL_MS = 2_000;
const WAIT_LIMIT_MS = 90_000;

export interface MediaRecordOptions<T> {
  resource: ResourceName;
  id: BaseKey | undefined;
  /** Отпечаток текущей картинки (URL пресета) — по его смене видно, что обработка закончилась. */
  imageOf?: (record: T) => string | null;
  /** Ревизия записи (`updated_at`): её смена без ожидания — тоже конец (тот же файл ещё раз). */
  revisionOf?: (record: T) => string;
  /** Есть ли загрузки, ждущие обработки (`*_pending`, фото товара `pending`). */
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
  const { resource, id, imageOf, revisionOf, pending } = options;
  // Отпечаток картинки и ревизия записи на момент привязки; `undefined` — ничего не ждём.
  const [waitFrom, setWaitFrom] = useState<
    { image: string | null; revision: string | null; at: number } | undefined
  >();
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
  const revision = record && revisionOf ? revisionOf(record) : null;
  const hasPending = record !== undefined && pending?.(record) === true;

  useEffect(() => {
    // Пока загрузка ждёт обработки, смена ревизии (её меняет и сама привязка) — не конец.
    if (
      waitFrom !== undefined &&
      !hasPending &&
      (image !== waitFrom.image || revision !== waitFrom.revision)
    ) {
      setWaitFrom(undefined);
    }
  }, [image, revision, hasPending, waitFrom]);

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
    setWaitFrom({ image, revision, at: Date.now() });
    void query.refetch();
  }, [image, revision, query]);

  return {
    record,
    isLoading: query.isLoading,
    awaitChange,
    processing: waitFrom !== undefined || hasPending,
    // Ожидание кончилось после предупреждения — оно больше не нужно.
    timedOut: timedOut && (pending === undefined || hasPending),
    refetch: query.refetch,
  };
}
