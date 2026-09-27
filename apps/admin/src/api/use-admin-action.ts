import { type BaseRecord, useCustomMutation, useInvalidate } from '@refinedev/core';
import { useCallback } from 'react';
import type { ResourceName } from './resources.ts';

// Нестандартные действия admin API (порядок, картинки) через `dataProvider.custom`:
// ошибки идут в общий обработчик Refine — уведомление и выход на 401 (authProvider.onError).

export interface AdminActionOptions {
  method: 'post' | 'put' | 'patch' | 'delete';
  /** Путь от `/api/admin/v1/` (`adminPaths`). */
  url: string;
  values?: unknown;
  /** Что перечитать после успеха. */
  invalidate?: { resource: ResourceName; id?: string };
  /** Текст уведомления об успехе; нет — без уведомления (порядок сохраняется молча). */
  successMessage?: string;
  /**
   * `false` — без общего уведомления об ошибке: вызывающий показывает своё (ImageUploader —
   * «загружено, но не привязано»), иначе модератор получит два. Выход на 401 работает и так.
   */
  notifyError?: boolean;
}

export function useAdminAction(): {
  run: <T extends BaseRecord = BaseRecord>(options: AdminActionOptions) => Promise<T>;
  isPending: boolean;
} {
  const { mutateAsync, mutation } = useCustomMutation();
  const invalidate = useInvalidate();

  const run = useCallback(
    async <T extends BaseRecord = BaseRecord>(options: AdminActionOptions): Promise<T> => {
      const response = await mutateAsync({
        url: options.url,
        method: options.method,
        values: (options.values ?? {}) as BaseRecord,
        successNotification: options.successMessage
          ? () => ({ type: 'success', message: options.successMessage ?? '' })
          : false,
        errorNotification:
          options.notifyError === false
            ? false
            : (error) => ({
                type: 'error',
                message: 'Действие не выполнено',
                description: error?.message ?? '',
              }),
      });
      if (options.invalidate) {
        const { resource, id } = options.invalidate;
        await invalidate({
          resource,
          id,
          invalidates: id === undefined ? ['list'] : ['list', 'detail'],
        });
      }
      return response.data as T;
    },
    [invalidate, mutateAsync],
  );

  return { run, isPending: mutation.isPending };
}
