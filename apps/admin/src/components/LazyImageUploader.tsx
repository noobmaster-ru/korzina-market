import { Skeleton } from 'antd';
import { lazy, Suspense } from 'react';
import type { ImageUploaderProps } from './ImageUploader.tsx';

// Uppy (≈200 КБ) грузится только там, где есть загрузка фото — на страницах редактирования.
const ImageUploader = lazy(async () => ({
  default: (await import('./ImageUploader.tsx')).ImageUploader,
}));

export function LazyImageUploader(props: ImageUploaderProps) {
  return (
    <Suspense
      fallback={<Skeleton.Node active style={{ width: '100%', height: props.height ?? 220 }} />}
    >
      <ImageUploader {...props} />
    </Suspense>
  );
}
