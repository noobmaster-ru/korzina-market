import type { AwsBody } from '@uppy/aws-s3';
import type { Meta, Uppy } from '@uppy/core';

// Привязка загруженных в S3 файлов к записи (§11: Uppy → S3 → `PUT …/image`, `POST …/images`).
// Отдельно от ImageUploader (там Dashboard и CSS), чтобы проверить тестом на голом Uppy.

export interface AttachOptions {
  /** Привязать `uploads/…` к записи (запрос admin API). */
  attach: (uploadKey: string) => Promise<unknown>;
  /** Привязка не удалась: показать модератору (файл к этому моменту уже убран с панели). */
  onAttachError: (fileName: string, error: unknown) => void;
}

/**
 * После каждой загрузки в S3 зовёт `attach`. Неудачная привязка убирает файл с панели: иначе в
 * режиме одной картинки Dashboard застревает на «Загружено» без кнопок (maxNumberOfFiles: 1,
 * showRemoveButtonAfterComplete: false), а в режиме нескольких Uppy отклоняет тот же файл как
 * дубликат. После удаления файл можно выбрать снова — он загрузится под новым ключом.
 * Когда всё загружено и привязки закончились — панель очищается для следующих фото.
 */
export function wireAttach(uppy: Uppy<Meta, AwsBody>, options: AttachOptions): void {
  const attaching = new Set<Promise<unknown>>();

  uppy.on('upload-success', (file, response) => {
    const key = response.body?.key;
    if (!file || !key) {
      return;
    }
    const task: Promise<unknown> = options
      .attach(key)
      .catch((error: unknown) => {
        uppy.removeFile(file.id);
        options.onAttachError(file.name ?? '', error);
      })
      .finally(() => attaching.delete(task));
    attaching.add(task);
  });

  uppy.on('complete', (result) => {
    if ((result.failed?.length ?? 0) > 0) {
      // Не загрузилось в S3: файл остаётся на панели с кнопкой повтора Uppy.
      return;
    }
    void Promise.allSettled([...attaching]).then(() => {
      const idle = Object.keys(uppy.getState().currentUploads).length === 0;
      if (idle) {
        uppy.clear();
      }
    });
  });
}
