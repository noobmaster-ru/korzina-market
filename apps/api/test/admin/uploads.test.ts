import type { AdminProductImage, UploadSignResponse } from '@tema/contracts';
import { createFakeS3, type FakeS3 } from '@tema/storage/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uploadExtension, uuidv7 } from '../../src/admin/uploads.ts';
import { type AdminTestContext, createAdminTestContext, json, type TestAdmin } from './helpers.ts';

// Подпись загрузок Uppy (PLAN §11: presigned multipart в S3) против fake-S3 из @tema/storage:
// он проверяет SigV4 каждого запроса независимой реализацией — так видно, что подписанный
// admin API запрос браузер действительно может выполнить. Без внешней сети.

let s3: FakeS3;
let t: AdminTestContext;
let moderator: TestAdmin;
let cookie: string;

beforeAll(async () => {
  s3 = await createFakeS3();
  t = await createAdminTestContext({ s3: s3.config() });
  moderator = await t.createAdmin('moderator');
  cookie = await t.login(moderator);
});

afterAll(async () => {
  await t?.close();
  await s3?.close();
});

const SIGN = '/api/admin/v1/uploads/sign';

async function sign(body: Record<string, unknown>): Promise<UploadSignResponse> {
  const response = await t.request('POST', SIGN, { cookie, body });
  expect(response.statusCode, response.body).toBe(200);
  return json<UploadSignResponse>(response);
}

/** Запрос «браузера» по подписанному URL. */
function send(signed: UploadSignResponse, method: string, body?: string | Buffer) {
  return fetch(signed.url, {
    method,
    headers: signed.headers,
    ...(body === undefined ? {} : { body }),
  });
}

const KEY_PATTERN =
  /^uploads\/[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$/;

describe('uploads/sign', () => {
  it('put_object: ключ назначает сервер, Content-Type в подписи, браузер кладёт объект', async () => {
    const signed = await sign({ operation: 'put_object', key: 'Фото с телефона.JPG' });
    expect(signed.key).toMatch(KEY_PATTERN);
    expect(signed.key).not.toContain('Фото');
    expect(signed.headers).toEqual({ 'content-type': 'image/jpeg' });
    expect(new URL(signed.url).searchParams.get('X-Amz-SignedHeaders')).toContain('content-type');

    const put = await send(signed, 'PUT', Buffer.from('jpeg bytes'));
    expect(put.status).toBe(200);
    expect(s3.get(signed.key)).toMatchObject({ contentType: 'image/jpeg' });

    // Другой Content-Type — подпись не сходится.
    const again = await sign({ operation: 'put_object', key: 'x.png' });
    const forged = await fetch(again.url, {
      method: 'PUT',
      headers: { 'content-type': 'text/html' },
      body: '<script>',
    });
    expect(forged.status).toBe(403);
    expect(s3.get(again.key)).toBeUndefined();
  });

  it('multipart: create → upload_part → list_parts → complete; abort', async () => {
    const created = await sign({ operation: 'create_multipart', key: 'big.webp' });
    expect(created.key).toMatch(KEY_PATTERN);
    const init = await send(created, 'POST');
    expect(init.status).toBe(200);
    const uploadId = /<UploadId>([^<]+)<\/UploadId>/.exec(await init.text())?.[1] ?? '';
    expect(uploadId).not.toBe('');

    const part = await sign({
      operation: 'upload_part',
      key: created.key,
      upload_id: uploadId,
      part_number: 1,
    });
    expect(part.key).toBe(created.key);
    const uploaded = await send(part, 'PUT', Buffer.from('webp part'));
    expect(uploaded.status).toBe(200);
    const etag = uploaded.headers.get('etag') ?? '';

    const listed = await send(
      await sign({ operation: 'list_parts', key: created.key, upload_id: uploadId }),
      'GET',
    );
    expect(await listed.text()).toContain('<PartNumber>1</PartNumber>');

    const complete = await send(
      await sign({ operation: 'complete_multipart', key: created.key, upload_id: uploadId }),
      'POST',
      `<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>${etag}</ETag></Part></CompleteMultipartUpload>`,
    );
    expect(complete.status).toBe(200);
    expect(s3.get(created.key)?.body.toString()).toBe('webp part');
    expect(s3.get(created.key)?.contentType).toBe('image/webp');

    const other = await sign({ operation: 'create_multipart', key: 'other.png' });
    const otherId = /<UploadId>([^<]+)<\/UploadId>/.exec(
      await (await send(other, 'POST')).text(),
    )?.[1];
    const aborted = await send(
      await sign({ operation: 'abort_multipart', key: other.key, upload_id: otherId ?? '' }),
      'DELETE',
    );
    expect(aborted.status).toBe(204);
  });

  it('загруженный ключ привязывается к товару (202, images.process)', async () => {
    const signed = await sign({ operation: 'put_object', key: 'photo.png' });
    await send(signed, 'PUT', Buffer.from('png bytes'));
    const root = json<{ id: string }>(
      await t.request('POST', '/api/admin/v1/categories', { cookie, body: { title: 'Корень' } }),
    );
    const sub = json<{ id: string }>(
      await t.request('POST', '/api/admin/v1/categories', {
        cookie,
        body: { title: 'Подкатегория', parent_id: root.id },
      }),
    );
    const supplier = json<{ id: string }>(
      await t.request('POST', '/api/admin/v1/suppliers', { cookie, body: { name: 'Поставщик' } }),
    );
    const product = json<{ id: string }>(
      await t.request('POST', '/api/admin/v1/products', {
        cookie,
        body: { supplier_id: supplier.id, category_id: sub.id, title: 'Товар', price_rub: 100 },
      }),
    );
    const attached = await t.request('POST', `/api/admin/v1/products/${product.id}/images`, {
      cookie,
      body: { upload_key: signed.key },
    });
    expect(attached.statusCode).toBe(202);
    const image = json<AdminProductImage>(attached);
    const row = await t.db
      .selectFrom('product_images')
      .select(['upload_key', 'status'])
      .where('id', '=', image.id)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({ upload_key: signed.key, status: 'pending' });
    expect(await t.jobs()).toContainEqual({ target: 'product_image', image_id: image.id });
  });

  it('неподдерживаемый формат и ключ вне uploads/ — 400; без сессии — 401', async () => {
    const svg = await t.request('POST', SIGN, {
      cookie,
      body: { operation: 'put_object', key: 'vector.svg' },
    });
    expect(svg.statusCode).toBe(400);
    expect(json(svg)).toMatchObject({
      error: { code: 'bad_request', fields: { key: expect.any(String) } },
    });

    const outside = await t.request('POST', SIGN, {
      cookie,
      body: { operation: 'upload_part', key: 'images/abc.jpg', upload_id: 'x', part_number: 1 },
    });
    expect(outside.statusCode).toBe(400);
    const traversal = await t.request('POST', SIGN, {
      cookie,
      body: { operation: 'abort_multipart', key: 'uploads/../images/abc.jpg', upload_id: 'x' },
    });
    expect(traversal.statusCode).toBe(400);

    const anonymous = await t.request('POST', SIGN, {
      body: { operation: 'put_object', key: 'a.jpg' },
    });
    expect(anonymous.statusCode).toBe(401);
  });

  it('подписанный URL не попадает в логи', async () => {
    const signed = await sign({ operation: 'put_object', key: 'log.jpg' });
    const signature = new URL(signed.url).searchParams.get('X-Amz-Signature') ?? '';
    expect(signature).not.toBe('');
    expect(t.logs.text()).not.toContain(signature);
    expect(t.logs.text()).not.toContain(s3.credentials.secretAccessKey);
  });
});

describe('без S3', () => {
  let bare: AdminTestContext;
  beforeAll(async () => {
    bare = await createAdminTestContext();
  });
  afterAll(async () => {
    await bare?.close();
  });

  it('uploads/sign — 500 internal, остальное работает', async () => {
    const who = await bare.createAdmin('moderator');
    const session = await bare.login(who);
    const response = await bare.request('POST', SIGN, {
      cookie: session,
      body: { operation: 'put_object', key: 'a.jpg' },
    });
    expect(response.statusCode).toBe(500);
    expect(json(response)).toMatchObject({ error: { code: 'internal' } });
    expect(
      (await bare.request('GET', '/api/admin/v1/categories', { cookie: session })).statusCode,
    ).toBe(200);
  });
});

describe('uuidv7 и расширения', () => {
  it('uuidv7: версия 7, вариант RFC, время в первых 48 битах', () => {
    const at = new Date('2026-09-27T12:34:56.789Z');
    const id = uuidv7(at);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16)).toBe(at.getTime());
    expect(uuidv7(at)).not.toBe(id);
  });

  it('расширение — только из поддерживаемых, без учёта регистра', () => {
    expect(uploadExtension('a.JPEG')).toBe('jpeg');
    expect(uploadExtension('upload.avif')).toBe('avif');
    expect(uploadExtension('upload.heic')).toBeNull();
    expect(uploadExtension('noext')).toBeNull();
    expect(uploadExtension('evil.jpg/../x')).toBeNull();
  });
});
