import type { AwsBody } from '@uppy/aws-s3';
import Uppy, { type Meta, type UppyFile } from '@uppy/core';
import { describe, expect, it, vi } from 'vitest';
import { wireAttach } from '../src/lib/uppy-attach.ts';

// Привязка загрузок к записи на голом Uppy (без Dashboard и S3): события `upload-success` и
// `complete` шлём сами — так их шлёт @uppy/aws-s3 после загрузки в S3.

type File = UppyFile<Meta, AwsBody>;

function createUppy(maxNumberOfFiles: number): Uppy<Meta, AwsBody> {
  return new Uppy<Meta, AwsBody>({ restrictions: { maxNumberOfFiles } });
}

function addPhoto(uppy: Uppy<Meta, AwsBody>, name = 'photo.jpg'): File {
  const id = uppy.addFile({
    name,
    type: 'image/jpeg',
    data: new Blob([name], { type: 'image/jpeg' }),
  });
  return uppy.getFile(id);
}

function uploaded(uppy: Uppy<Meta, AwsBody>, file: File, key: string): void {
  uppy.emit('upload-success', file, {
    status: 200,
    body: { key, location: `https://s3.example.test/${key}` },
    uploadURL: `https://s3.example.test/${key}`,
  });
}

function completed(uppy: Uppy<Meta, AwsBody>, files: File[], failed: File[] = []): void {
  uppy.emit('complete', { successful: files, failed, uploadID: 'u1' });
}

describe('wireAttach: привязка загруженного фото к записи', () => {
  it('ключ загрузки уходит в attach; после привязки панель очищается', async () => {
    const uppy = createUppy(1);
    const attach = vi.fn(async () => undefined);
    const onAttachError = vi.fn();
    wireAttach(uppy, { attach, onAttachError });

    const file = addPhoto(uppy);
    uploaded(uppy, file, 'uploads/0192.jpg');
    completed(uppy, [file]);

    await vi.waitFor(() => expect(uppy.getFiles()).toHaveLength(0));
    expect(attach).toHaveBeenCalledWith('uploads/0192.jpg');
    expect(onAttachError).not.toHaveBeenCalled();
  });

  it('привязка не удалась — файл уходит с панели, то же фото можно выбрать снова (одна картинка)', async () => {
    const uppy = createUppy(1);
    const onAttachError = vi.fn();
    wireAttach(uppy, {
      attach: () => Promise.reject(new Error('Ошибка сервера — повторите позже')),
      onAttachError,
    });

    const file = addPhoto(uppy, 'avatar.png');
    uploaded(uppy, file, 'uploads/0193.png');
    completed(uppy, [file]);

    await vi.waitFor(() => expect(onAttachError).toHaveBeenCalledTimes(1));
    expect(onAttachError).toHaveBeenCalledWith('avatar.png', expect.any(Error));
    expect(uppy.getFiles()).toHaveLength(0);
    // Раньше тут был тупик: maxNumberOfFiles 1 и файл на панели — выбрать нечего.
    expect(() => addPhoto(uppy, 'avatar.png')).not.toThrow();
    expect(uppy.getFiles()).toHaveLength(1);
  });

  it('несколько фото: неудачное убирается (не «уже добавлен»), удачные остаются до конца привязок', async () => {
    const uppy = createUppy(30);
    let release: () => void = () => undefined;
    const slow = new Promise<void>((resolve) => {
      release = resolve;
    });
    const onAttachError = vi.fn();
    wireAttach(uppy, {
      attach: (key) => (key.endsWith('bad.jpg') ? Promise.reject(new Error('409')) : slow),
      onAttachError,
    });

    const good = addPhoto(uppy, 'good.jpg');
    const bad = addPhoto(uppy, 'bad.jpg');
    uploaded(uppy, good, 'uploads/good.jpg');
    uploaded(uppy, bad, 'uploads/bad.jpg');
    completed(uppy, [good, bad]);

    await vi.waitFor(() =>
      expect(onAttachError).toHaveBeenCalledWith('bad.jpg', expect.any(Error)),
    );
    expect(uppy.getFiles().map((file) => file.name)).toEqual(['good.jpg']);
    expect(() => addPhoto(uppy, 'bad.jpg')).not.toThrow();

    release();
    await vi.waitFor(() => expect(uppy.getFiles()).toHaveLength(0));
  });

  it('загрузка в S3 не удалась — файл остаётся на панели для повтора', async () => {
    const uppy = createUppy(1);
    const attach = vi.fn(async () => undefined);
    wireAttach(uppy, { attach, onAttachError: vi.fn() });

    const file = addPhoto(uppy);
    completed(uppy, [], [file]);

    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(uppy.getFiles()).toHaveLength(1);
    expect(attach).not.toHaveBeenCalled();
  });
});
