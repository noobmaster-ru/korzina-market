import { useNotification } from '@refinedev/core';
import type { UploadSignResponse } from '@tema/contracts';
import AwsS3, { type AwsBody } from '@uppy/aws-s3';
import Uppy, { type Meta } from '@uppy/core';
import Dashboard from '@uppy/react/dashboard';
import { useEffect, useRef, useState } from 'react';
import { adminHttp } from '../api/http.ts';
import { adminPaths } from '../api/resources.ts';
import { wireAttach } from '../lib/uppy-attach.ts';
import {
  ALLOWED_IMAGE_TYPES,
  MAX_IMAGE_BYTES,
  type PresignableRequest,
  proposedObjectKey,
  toSignBody,
} from '../lib/uppy-sign.ts';
import { uppyLocaleRu } from './uppy-locale.ts';
import '@uppy/core/css/style.min.css';
import '@uppy/dashboard/css/style.min.css';

// Загрузка фото (§11): Uppy Dashboard → прямо в S3 по подписанным admin API запросам
// (presigned; multipart — для файлов больше 5 МБ, меньшие Uppy шлёт одним PUT: part меньше
// 5 МБ S3 не принимает). Готовый ключ `uploads/…` компонент отдаёт в `onUploaded` — родитель
// привязывает его к записи (`PUT …/image`, `POST …/images`), дальше — `images.process` (§10).
// CORS бакета должен пускать origin admin.<domain> и отдавать ETag (apps/admin/README.md).

type UploadBody = AwsBody;

async function signRequest(request: PresignableRequest): Promise<UploadSignResponse> {
  return adminHttp.request<UploadSignResponse>(adminPaths.uploadSign, {
    method: 'POST',
    body: toSignBody(request),
  });
}

function createUppy(multiple: boolean): Uppy<Meta, UploadBody> {
  const uppy = new Uppy<Meta, UploadBody>({
    autoProceed: true,
    locale: uppyLocaleRu,
    restrictions: {
      allowedFileTypes: [...ALLOWED_IMAGE_TYPES],
      maxFileSize: MAX_IMAGE_BYTES,
      maxNumberOfFiles: multiple ? 30 : 1,
    },
  });
  uppy.use(AwsS3, {
    signRequest,
    // true = multipart, если файл больше минимальной части S3 (5 МБ); меньше — один PUT.
    shouldUseMultipart: true,
    generateObjectKey: (file) => proposedObjectKey({ name: file.name, type: file.type }),
    // Метаданные файла (имя с компьютера) в S3 не отправляем.
    allowedMetaFields: false,
    limit: 3,
  });
  return uppy;
}

export interface ImageUploaderProps {
  /** Несколько файлов (фото товара) или один (аватар, картинка категории/плитки). */
  multiple?: boolean;
  note?: string;
  height?: number;
  /**
   * Файл загружен в S3: привязать `uploadKey` к записи. Ошибка — уведомление компонента (своё
   * уведомление вызывающий отключает), файл уходит с панели, чтобы его можно было выбрать снова.
   */
  onUploaded: (uploadKey: string) => Promise<unknown>;
}

export function ImageUploader({
  multiple = false,
  note,
  height = 220,
  onUploaded,
}: ImageUploaderProps) {
  const [uppy, setUppy] = useState<Uppy<Meta, UploadBody> | null>(null);
  const { open } = useNotification();
  const onUploadedRef = useRef(onUploaded);
  onUploadedRef.current = onUploaded;
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    // Экземпляр — в эффекте, а не в инициализаторе useState: StrictMode монтирует дважды, и
    // уничтоженный в cleanup экземпляр иначе остался бы в состоянии.
    const instance = createUppy(multiple);
    wireAttach(instance, {
      attach: (uploadKey) => onUploadedRef.current(uploadKey),
      onAttachError: (fileName, error) => {
        openRef.current?.({
          type: 'error',
          message: `Фото «${fileName}» загружено, но не привязано — выберите его ещё раз`,
          description: error instanceof Error ? error.message : String(error),
        });
      },
    });

    setUppy(instance);
    return () => {
      instance.destroy();
    };
  }, [multiple]);

  if (!uppy) {
    return null;
  }
  return (
    <Dashboard
      uppy={uppy}
      height={height}
      width="100%"
      note={note ?? null}
      proudlyDisplayPoweredByUppy={false}
      hideProgressAfterFinish
      showRemoveButtonAfterComplete={false}
    />
  );
}
