import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createS3Client, type S3Client, S3Error } from '../src/s3.ts';
import { createFakeS3, type FakeS3 } from '../src/testing/fake-s3.ts';

// Клиент S3 против локального fake-S3 (без внешней сети): каждый запрос проверяется независимой
// реализацией SigV4 (src/testing/sigv4.ts).

let fake: FakeS3;
let s3: S3Client;

beforeAll(async () => {
  fake = await createFakeS3();
  s3 = createS3Client(fake.config());
});

afterAll(async () => {
  await fake?.close();
});

describe('объекты', () => {
  it('PUT → HEAD → GET → DELETE; content-type и cache-control сохраняются', async () => {
    const body = Buffer.from('привет, S3');
    const put = await s3.putObject('images/a.txt', body, {
      contentType: 'text/plain; charset=utf-8',
      cacheControl: 'public, max-age=31536000, immutable',
    });
    expect(put.etag).toMatch(/^[0-9a-f]{32}$/);

    expect(await s3.headObject('images/a.txt')).toEqual({
      contentLength: body.byteLength,
      contentType: 'text/plain; charset=utf-8',
      etag: put.etag,
    });
    const got = await s3.getObject('images/a.txt');
    expect(got.body.equals(body)).toBe(true);
    expect(got.contentLength).toBe(body.byteLength);
    expect(fake.get('images/a.txt')?.cacheControl).toBe('public, max-age=31536000, immutable');

    await s3.deleteObject('images/a.txt');
    expect(await s3.headObject('images/a.txt')).toBeNull();
    // Повторное удаление — не ошибка (как в S3).
    await s3.deleteObject('images/a.txt');
  });

  it('ключи с пробелами, кириллицей и спецсимволами подписываются правильно', async () => {
    const key = "uploads/Фото товара (1)!'*~.jpg";
    await s3.putObject(key, 'x');
    expect(fake.get(key)?.body.toString()).toBe('x');
    expect((await s3.getObject(key)).body.toString()).toBe('x');
  });

  it('нет объекта — S3Error NoSuchKey 404, без повторов', async () => {
    const before = fake.requests.length;
    const error = await s3.getObject('missing/key.jpg').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(S3Error);
    expect(error).toMatchObject({
      operation: 'get_object',
      key: 'missing/key.jpg',
      status: 404,
      code: 'NoSuchKey',
      retryable: false,
    });
    expect(fake.requests.length - before).toBe(1);
  });

  it('maxBytes: больше предела — EntityTooLarge', async () => {
    fake.put('big.bin', Buffer.alloc(10_000));
    await expect(s3.getObject('big.bin', { maxBytes: 9_999 })).rejects.toMatchObject({
      code: 'EntityTooLarge',
      retryable: false,
    });
    expect((await s3.getObject('big.bin', { maxBytes: 10_000 })).body.byteLength).toBe(10_000);
  });

  it('503 SlowDown — повтор с успехом; исчерпание повторов — ошибка retryable', async () => {
    fake.failNext(2);
    await s3.putObject('retry.txt', 'ok');
    expect(fake.get('retry.txt')?.body.toString()).toBe('ok');

    const noRetry = createS3Client({ ...fake.config(), retries: 1 });
    fake.failNext(2);
    await expect(noRetry.getObject('retry.txt')).rejects.toMatchObject({
      status: 503,
      code: 'SlowDown',
      retryable: true,
    });
    fake.failNext(0);
  });

  it('недопустимые ключи отклоняются до запроса', async () => {
    for (const key of ['', '/abs', 'a//b', 'a/../b', 'a/./b']) {
      await expect(s3.putObject(key, 'x')).rejects.toThrow(/недопустимый ключ/);
    }
  });
});

describe('ошибки без секретов', () => {
  it('чужой секрет — 403 SignatureDoesNotMatch; секрета нет ни в тексте, ни в JSON ошибки', async () => {
    const secret = 'wrong-secret-VALUE-must-not-leak-123456';
    const client = createS3Client({ ...fake.config(), secretAccessKey: secret });
    const error = (await client.getObject('x').catch((e: unknown) => e)) as S3Error;
    expect(error).toMatchObject({ status: 403, code: 'SignatureDoesNotMatch', retryable: false });
    const dump = `${error.message}\n${error.stack}\n${JSON.stringify(error)}\n${String(error.cause)}`;
    expect(dump).not.toContain(secret);
    expect(dump).not.toContain('X-Amz-Signature');
    expect(dump).not.toMatch(/Signature=[0-9a-f]{64}/);
  });

  it('нет ответа — Timeout (status 0, retryable)', async () => {
    const hang = createServer(() => {});
    await new Promise<void>((resolve) => hang.listen(0, '127.0.0.1', resolve));
    const { port } = hang.address() as AddressInfo;
    try {
      const client = createS3Client({
        ...fake.config(),
        endpoint: `http://127.0.0.1:${port}`,
        timeoutMs: 100,
        retries: 1,
      });
      await expect(client.headObject('x')).rejects.toMatchObject({
        status: 0,
        code: 'Timeout',
        retryable: true,
      });
    } finally {
      hang.closeAllConnections();
      await new Promise((resolve) => hang.close(resolve));
    }
  });

  it('нет сервера — NetworkError', async () => {
    const client = createS3Client({
      ...fake.config(),
      endpoint: 'http://127.0.0.1:9',
      retries: 0,
    });
    await expect(client.headObject('x')).rejects.toMatchObject({ code: 'NetworkError' });
  });
});

describe('multipart на сервере', () => {
  it('create → part ×2 → list → complete собирает объект', async () => {
    const key = 'uploads/multi.bin';
    const { uploadId } = await s3.createMultipartUpload(key, { contentType: 'image/jpeg' });
    const one = Buffer.alloc(1024, 1);
    const two = Buffer.alloc(512, 2);
    const p1 = await s3.uploadPart(key, uploadId, 1, one);
    const p2 = await s3.uploadPart(key, uploadId, 2, two);
    expect(await s3.listParts(key, uploadId)).toEqual([
      { partNumber: 1, etag: p1.etag, size: 1024 },
      { partNumber: 2, etag: p2.etag, size: 512 },
    ]);
    const done = await s3.completeMultipartUpload(key, uploadId, [
      { partNumber: 2, etag: p2.etag },
      { partNumber: 1, etag: p1.etag },
    ]);
    expect(done.etag).toMatch(/-2$/);
    expect(fake.get(key)?.body.equals(Buffer.concat([one, two]))).toBe(true);
    expect(fake.get(key)?.contentType).toBe('image/jpeg');
  });

  it('abort удаляет загрузку; неверный ETag части — InvalidPart', async () => {
    const key = 'uploads/aborted.bin';
    const { uploadId } = await s3.createMultipartUpload(key);
    await s3.uploadPart(key, uploadId, 1, Buffer.from('a'));
    await expect(
      s3.completeMultipartUpload(key, uploadId, [{ partNumber: 1, etag: 'deadbeef' }]),
    ).rejects.toMatchObject({ code: 'InvalidPart' });
    await s3.abortMultipartUpload(key, uploadId);
    await expect(s3.listParts(key, uploadId)).rejects.toMatchObject({ code: 'NoSuchUpload' });
  });
});

describe('presigned URL для браузера (Uppy signRequest, §11)', () => {
  it('put_object с Content-Type: браузер шлёт подписанный заголовок; другой тип — 403', async () => {
    const signed = await s3.presign({
      operation: 'put_object',
      key: 'uploads/photo.jpg',
      contentType: 'image/jpeg',
    });
    expect(signed.method).toBe('PUT');
    expect(signed.headers).toEqual({ 'content-type': 'image/jpeg' });
    const url = new URL(signed.url);
    expect(url.searchParams.get('X-Amz-Expires')).toBe('900');
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('content-type;host');

    const ok = await fetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: Buffer.from('jpeg'),
    });
    expect(ok.status).toBe(200);
    expect(fake.get('uploads/photo.jpg')?.contentType).toBe('image/jpeg');

    const wrong = await fetch(signed.url, {
      method: 'PUT',
      headers: { 'content-type': 'text/html' },
      body: 'x',
    });
    expect(wrong.status).toBe(403);
  });

  it('полный цикл multipart по presigned URL, как делает Uppy', async () => {
    const key = 'uploads/uppy.bin';
    const create = await s3.presign({ operation: 'create_multipart', key });
    const created = await fetch(create.url, { method: create.method, headers: create.headers });
    const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(await created.text())?.[1] ?? '';
    expect(uploadId).not.toBe('');

    const etags: string[] = [];
    for (const [index, chunk] of [Buffer.alloc(100, 7), Buffer.alloc(50, 8)].entries()) {
      const part = await s3.presign({
        operation: 'upload_part',
        key,
        uploadId,
        partNumber: index + 1,
      });
      const response = await fetch(part.url, { method: part.method, body: chunk });
      expect(response.status).toBe(200);
      etags.push(response.headers.get('etag') ?? '');
    }

    const list = await s3.presign({ operation: 'list_parts', key, uploadId });
    expect((await fetch(list.url)).status).toBe(200);

    const complete = await s3.presign({ operation: 'complete_multipart', key, uploadId });
    const xml = `<CompleteMultipartUpload>${etags
      .map((etag, i) => `<Part><PartNumber>${i + 1}</PartNumber><ETag>${etag}</ETag></Part>`)
      .join('')}</CompleteMultipartUpload>`;
    const completed = await fetch(complete.url, { method: complete.method, body: xml });
    expect(completed.status).toBe(200);
    // S3mini из @uppy/aws-s3 6 без <Location> и <Key> считает загрузку неудачной.
    const done = await completed.text();
    expect(done).toMatch(
      /<Location>http:\/\/127\.0\.0\.1:\d+\/tema-test\/uploads\/uppy\.bin<\/Location>/,
    );
    expect(done).toContain('<Key>uploads/uppy.bin</Key>');
    expect(fake.get(key)?.body.byteLength).toBe(150);

    const abort = await s3.presign({ operation: 'abort_multipart', key, uploadId });
    expect(abort.method).toBe('DELETE');
  });

  it('get_object; истёкший URL — 403', async () => {
    fake.put('images/x.jpg', 'img', 'image/jpeg');
    const fresh = await s3.presign({ operation: 'get_object', key: 'images/x.jpg', expiresIn: 60 });
    const response = await fetch(fresh.url);
    expect(response.status).toBe(200);
    expect(await response.text()).toBe('img');

    const past = createS3Client({ ...fake.config(), now: () => new Date(Date.now() - 120_000) });
    const expired = await past.presign({
      operation: 'get_object',
      key: 'images/x.jpg',
      expiresIn: 60,
    });
    expect((await fetch(expired.url)).status).toBe(403);
  });

  it('virtual-host по умолчанию: бакет в имени хоста (Timeweb S3)', async () => {
    const client = createS3Client({
      endpoint: 'https://s3.twcstorage.ru',
      region: 'ru-1',
      bucket: 'tema-staging-images',
      accessKeyId: 'AK',
      secretAccessKey: 'SK',
    });
    const signed = await client.presign({
      operation: 'upload_part',
      key: 'uploads/a.jpg',
      uploadId: 'u1',
      partNumber: 3,
    });
    const url = new URL(signed.url);
    expect(url.host).toBe('tema-staging-images.s3.twcstorage.ru');
    expect(url.pathname).toBe('/uploads/a.jpg');
    expect(url.searchParams.get('partNumber')).toBe('3');
    expect(url.searchParams.get('uploadId')).toBe('u1');
    expect(url.searchParams.get('X-Amz-Credential')).toMatch(/^AK\/\d{8}\/ru-1\/s3\/aws4_request$/);
  });

  it('проверка аргументов: срок и номер части', async () => {
    await expect(s3.presign({ operation: 'get_object', key: 'a', expiresIn: 0 })).rejects.toThrow(
      /срок/,
    );
    await expect(
      s3.presign({ operation: 'upload_part', key: 'a', uploadId: 'u', partNumber: 10_001 }),
    ).rejects.toThrow(/номер части/);
  });
});

describe('конфигурация', () => {
  it('ошибки — сразу при создании клиента', () => {
    const base = fake.config();
    expect(() => createS3Client({ ...base, endpoint: 'not a url' })).toThrow(/endpoint/);
    expect(() => createS3Client({ ...base, endpoint: 'ftp://x' })).toThrow(/endpoint/);
    expect(() => createS3Client({ ...base, bucket: 'Bad_Bucket' })).toThrow(/бакета/);
    expect(() => createS3Client({ ...base, secretAccessKey: '' })).toThrow(/ключи/);
  });
});
