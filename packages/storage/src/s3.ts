import { createHash } from 'node:crypto';
import { AwsV4Signer } from 'aws4fetch';
import { escapeXmlText, xmlBlocks, xmlText } from './s3-xml.ts';

// Клиент S3 (PLAN §3 «Изображения», §9, §11, §13.1): оригиналы фото в S3 в РФ (Timeweb Cloud,
// endpoint https://s3.twcstorage.ru, регион ru-1). Подпись — AWS Signature V4 через aws4fetch,
// транспорт — глобальный fetch Node.
//
// Что умеет:
// - серверные операции: PUT/GET/HEAD/DELETE объекта и multipart (create/upload part/complete/
//   abort/list parts) — их использует worker (`images.process`, §10);
// - presigned URL для браузера: GET/PUT объекта и все шаги multipart в том же наборе операций,
//   что `POST /api/admin/v1/uploads/sign` (@tema/contracts, admin/uploads.ts) и `signRequest`
//   из @uppy/aws-s3 6 (§11: Uppy → presigned multipart).
//
// Ошибки — `S3Error` без секретов: в тексте только операция, ключ объекта, HTTP-статус и код
// S3. Заголовков подписи и URL с `X-Amz-Signature` в ошибках нет.

export interface S3Config {
  /** Endpoint провайдера: `https://s3.twcstorage.ru`. */
  readonly endpoint: string;
  /** Регион для подписи: `ru-1` у Timeweb. */
  readonly region: string;
  readonly bucket: string;
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  /**
   * `true` — path-style (`<endpoint>/<bucket>/<ключ>`), нужен для локального fake-S3 и
   * провайдеров без поддоменов бакетов. По умолчанию virtual-host (`<bucket>.<host>/<ключ>`):
   * у Timeweb работает, и так же адресует бакет CORS браузера.
   */
  readonly forcePathStyle?: boolean;
  /** Таймаут одной попытки запроса, мс. По умолчанию 30 000. */
  readonly timeoutMs?: number;
  /** Повторы при сетевой ошибке, таймауте, 5xx и 429. По умолчанию 3. */
  readonly retries?: number;
  /** Для тестов: часы для подписи (фиксированная дата — известные векторы SigV4). */
  readonly now?: () => Date;
  /** Для тестов: пауза между повторами, мс (база экспоненты). По умолчанию 200. */
  readonly retryBaseDelayMs?: number;
}

/** Операции S3 — в `S3Error.operation` и в логах. */
export type S3Operation =
  | 'put_object'
  | 'get_object'
  | 'head_object'
  | 'delete_object'
  | 'create_multipart'
  | 'upload_part'
  | 'complete_multipart'
  | 'abort_multipart'
  | 'list_parts';

/**
 * Операции, которые можно подписать для браузера. Имена — как `operation` в контракте
 * `uploadSignBodySchema` (@tema/contracts), плюс `get_object` для скачивания.
 */
export type S3PresignRequest =
  | {
      readonly operation: 'put_object';
      readonly key: string;
      /** Подписать `Content-Type`: браузер обязан прислать ровно его (вернётся в `headers`). */
      readonly contentType?: string;
      readonly expiresIn?: number;
    }
  | {
      readonly operation: 'create_multipart';
      readonly key: string;
      readonly contentType?: string;
      readonly expiresIn?: number;
    }
  | {
      readonly operation: 'upload_part';
      readonly key: string;
      readonly uploadId: string;
      readonly partNumber: number;
      readonly expiresIn?: number;
    }
  | {
      readonly operation: 'complete_multipart' | 'abort_multipart' | 'list_parts';
      readonly key: string;
      readonly uploadId: string;
      readonly expiresIn?: number;
    }
  | { readonly operation: 'get_object'; readonly key: string; readonly expiresIn?: number };

/**
 * Подписанный запрос для браузера — форма `PresignedResponse` Uppy: URL и заголовки, которые
 * вошли в подпись и которые браузер обязан отправить как есть.
 */
export interface S3PresignedRequest {
  readonly method: 'GET' | 'PUT' | 'POST' | 'DELETE';
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
}

export interface S3PutOptions {
  readonly contentType?: string;
  /** Например, `public, max-age=31536000, immutable` для обработанных оригиналов. */
  readonly cacheControl?: string;
}

export interface S3ObjectInfo {
  readonly contentLength: number;
  readonly contentType: string | undefined;
  /** ETag без кавычек. */
  readonly etag: string | undefined;
}

export interface S3Object extends S3ObjectInfo {
  readonly body: Buffer;
}

export interface S3Part {
  readonly partNumber: number;
  /** ETag без кавычек. */
  readonly etag: string;
  readonly size?: number;
}

export interface S3Client {
  readonly bucket: string;
  putObject(
    key: string,
    body: Uint8Array | string,
    options?: S3PutOptions,
  ): Promise<{ etag: string | undefined }>;
  /**
   * Объект целиком в память. `maxBytes` — верхняя граница размера: больше — `S3Error` с кодом
   * `EntityTooLarge` (без скачивания, если размер известен заранее). Нет объекта — `NoSuchKey`.
   */
  getObject(key: string, options?: { readonly maxBytes?: number }): Promise<S3Object>;
  /** Метаданные объекта; `null`, если его нет. */
  headObject(key: string): Promise<S3ObjectInfo | null>;
  /** Удаление; отсутствие объекта ошибкой не считается (как в S3). */
  deleteObject(key: string): Promise<void>;
  createMultipartUpload(key: string, options?: S3PutOptions): Promise<{ uploadId: string }>;
  uploadPart(
    key: string,
    uploadId: string,
    partNumber: number,
    body: Uint8Array,
  ): Promise<{ etag: string }>;
  completeMultipartUpload(
    key: string,
    uploadId: string,
    parts: readonly S3Part[],
  ): Promise<{ etag: string | undefined }>;
  abortMultipartUpload(key: string, uploadId: string): Promise<void>;
  /** Все загруженные части (со всеми страницами ответа). */
  listParts(key: string, uploadId: string): Promise<S3Part[]>;
  /** Presigned URL для браузера (Uppy `signRequest`, §11). Срок по умолчанию — 15 минут. */
  presign(request: S3PresignRequest): Promise<S3PresignedRequest>;
}

/** Ошибка S3 без секретов: операция, ключ, статус, код S3. */
export class S3Error extends Error {
  override readonly name = 'S3Error';
  readonly operation: S3Operation;
  readonly key: string;
  /** HTTP-статус; 0 — ответа нет (сеть, таймаут). */
  readonly status: number;
  /** Код S3 (`NoSuchKey`, `AccessDenied`…) или свой: `NetworkError`, `Timeout`, `EntityTooLarge`. */
  readonly code: string;
  readonly requestId: string | undefined;
  /** Имеет смысл повторить позже: сеть, таймаут, 5xx, 429. */
  readonly retryable: boolean;

  constructor(details: {
    operation: S3Operation;
    key: string;
    status: number;
    code: string;
    message?: string | undefined;
    requestId?: string | undefined;
    cause?: unknown;
  }) {
    const suffix = details.message ? `: ${details.message}` : '';
    super(
      `S3 ${details.operation} «${details.key}»: ${details.status || 'нет ответа'} ${details.code}${suffix}`,
      details.cause === undefined ? undefined : { cause: details.cause },
    );
    this.operation = details.operation;
    this.key = details.key;
    this.status = details.status;
    this.code = details.code;
    this.requestId = details.requestId;
    this.retryable = details.status === 0 || details.status === 429 || details.status >= 500;
  }
}

/** Срок presigned URL по умолчанию: 15 минут — с запасом на загрузку одной части. */
export const S3_PRESIGN_DEFAULT_EXPIRES_S = 900;
/** Предел SigV4 для presigned URL: 7 дней. */
export const S3_PRESIGN_MAX_EXPIRES_S = 604_800;

const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
const MAX_KEY_BYTES = 1024;
const MAX_ERROR_MESSAGE = 200;

/** Время в формате SigV4: `20130524T000000Z`. */
export function amzDate(date: Date): string {
  return date.toISOString().replace(/[:-]|\.\d{3}/g, '');
}

function sha256Hex(body: Uint8Array | string): string {
  return createHash('sha256').update(body).digest('hex');
}

/** RFC 3986: encodeURIComponent не трогает `!'()*`, а SigV4 требует их экранировать. */
function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Ключ объекта: непустой, ≤ 1024 байт, без ведущего «/», пустых сегментов и «.»/«..»
 * (иначе `new URL` нормализует путь и подпись разойдётся с запросом).
 */
export function assertValidObjectKey(key: string): void {
  const segments = key.split('/');
  if (
    key === '' ||
    Buffer.byteLength(key) > MAX_KEY_BYTES ||
    segments.some((s) => s === '' || s === '.' || s === '..')
  ) {
    throw new TypeError(`S3: недопустимый ключ объекта «${key.slice(0, 100)}»`);
  }
}

function encodeKey(key: string): string {
  return key.split('/').map(encodeRfc3986).join('/');
}

function stripQuotes(etag: string | null | undefined): string | undefined {
  if (etag == null || etag === '') return undefined;
  return etag.replace(/^"+|"+$/g, '');
}

interface SigningCredentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly region: string;
}

/**
 * Подписывает запрос к S3 заголовком `Authorization` (SigV4). В подпись входят ВСЕ
 * переданные заголовки (плюс host): так подписываются и `content-type`, и `range` —
 * как в примерах AWS. `x-amz-content-sha256` — хеш тела (для пустого тела — хеш пустой строки).
 * Экспортируется для проверки по известным векторам AWS.
 */
export async function signS3Request(
  credentials: SigningCredentials,
  request: {
    readonly method: string;
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly payloadHash?: string;
    readonly datetime: string;
  },
): Promise<{ url: URL; headers: Headers }> {
  const headers = new Headers(request.headers);
  headers.set('x-amz-content-sha256', request.payloadHash ?? EMPTY_SHA256);
  const signer = new AwsV4Signer({
    method: request.method,
    url: request.url,
    headers,
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    service: 's3',
    region: credentials.region,
    datetime: request.datetime,
    allHeaders: true,
  });
  const signed = await signer.sign();
  return { url: signed.url, headers: signed.headers };
}

/**
 * Presigned URL (SigV4 в query). В подпись входят host и переданные заголовки; тело —
 * `UNSIGNED-PAYLOAD` (его ещё нет). Экспортируется для проверки по известному вектору AWS.
 */
export async function presignS3Url(
  credentials: SigningCredentials,
  request: {
    readonly method: string;
    readonly url: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly expiresIn: number;
    readonly datetime: string;
  },
): Promise<string> {
  const url = new URL(request.url);
  url.searchParams.set('X-Amz-Expires', String(request.expiresIn));
  const signer = new AwsV4Signer({
    method: request.method,
    url: url.toString(),
    headers: request.headers ?? {},
    accessKeyId: credentials.accessKeyId,
    secretAccessKey: credentials.secretAccessKey,
    service: 's3',
    region: credentials.region,
    datetime: request.datetime,
    signQuery: true,
    allHeaders: true,
  });
  const signed = await signer.sign();
  return signed.url.toString();
}

interface RawResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly body: Buffer;
}

interface RequestSpec {
  readonly operation: S3Operation;
  readonly method: 'GET' | 'PUT' | 'POST' | 'DELETE' | 'HEAD';
  readonly key: string;
  readonly query?: Readonly<Record<string, string>>;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: Uint8Array | string;
  /** Статусы успеха. */
  readonly ok: readonly number[];
  /** Для getObject: предел размера тела. */
  readonly maxBytes?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function presignMethod(operation: S3PresignRequest['operation']): S3PresignedRequest['method'] {
  switch (operation) {
    case 'get_object':
    case 'list_parts':
      return 'GET';
    case 'put_object':
    case 'upload_part':
      return 'PUT';
    case 'create_multipart':
    case 'complete_multipart':
      return 'POST';
    case 'abort_multipart':
      return 'DELETE';
  }
}

function presignQuery(request: S3PresignRequest): Record<string, string> {
  switch (request.operation) {
    case 'create_multipart':
      return { uploads: '' };
    case 'upload_part':
      return { partNumber: String(request.partNumber), uploadId: request.uploadId };
    case 'complete_multipart':
    case 'abort_multipart':
    case 'list_parts':
      return { uploadId: request.uploadId };
    default:
      return {};
  }
}

function assertPartNumber(partNumber: number): void {
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
    throw new TypeError('S3: номер части — целое 1…10000');
  }
}

export function createS3Client(config: S3Config): S3Client {
  let endpoint: URL;
  try {
    endpoint = new URL(config.endpoint);
  } catch {
    throw new TypeError('S3: endpoint должен быть URL (https://…)');
  }
  if (endpoint.protocol !== 'https:' && endpoint.protocol !== 'http:') {
    throw new TypeError('S3: endpoint должен быть http(s)-URL');
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(config.bucket)) {
    throw new TypeError('S3: недопустимое имя бакета');
  }
  if (config.region === '' || config.accessKeyId === '' || config.secretAccessKey === '') {
    throw new TypeError('S3: регион и ключи доступа обязательны');
  }
  const credentials: SigningCredentials = {
    accessKeyId: config.accessKeyId,
    secretAccessKey: config.secretAccessKey,
    region: config.region,
  };
  const timeoutMs = config.timeoutMs ?? 30_000;
  const retries = config.retries ?? 3;
  const retryBaseDelayMs = config.retryBaseDelayMs ?? 200;
  const now = config.now ?? (() => new Date());
  const basePath = endpoint.pathname.replace(/\/+$/, '');

  function objectUrl(key: string, query: Readonly<Record<string, string>> = {}): URL {
    assertValidObjectKey(key);
    const url = new URL(endpoint.origin);
    if (config.forcePathStyle) {
      url.pathname = `${basePath}/${config.bucket}/${encodeKey(key)}`;
    } else {
      url.host = `${config.bucket}.${endpoint.host}`;
      url.pathname = `${basePath}/${encodeKey(key)}`;
    }
    for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
    return url;
  }

  function errorFromResponse(spec: RequestSpec, response: RawResponse): S3Error {
    const xml = response.body.toString('utf8');
    const message = xmlText(xml, 'Message');
    return new S3Error({
      operation: spec.operation,
      key: spec.key,
      status: response.status,
      code:
        xmlText(xml, 'Code') ?? (response.status === 404 ? 'NoSuchKey' : `Http${response.status}`),
      message: message?.slice(0, MAX_ERROR_MESSAGE),
      requestId: xmlText(xml, 'RequestId') ?? response.headers.get('x-amz-request-id') ?? undefined,
    });
  }

  async function readBody(spec: RequestSpec, response: Response): Promise<Buffer> {
    if (spec.maxBytes === undefined || response.body === null) {
      return Buffer.from(await response.arrayBuffer());
    }
    const declared = Number(response.headers.get('content-length'));
    const tooLarge = () =>
      new S3Error({
        operation: spec.operation,
        key: spec.key,
        status: response.status,
        code: 'EntityTooLarge',
        message: `больше ${spec.maxBytes} байт`,
      });
    if (Number.isFinite(declared) && declared > spec.maxBytes) {
      await response.body.cancel().catch(() => {});
      throw tooLarge();
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    for await (const chunk of response.body) {
      total += chunk.byteLength;
      if (total > spec.maxBytes) throw tooLarge();
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async function attempt(spec: RequestSpec): Promise<RawResponse> {
    const url = objectUrl(spec.key, spec.query);
    const body = spec.body;
    const signed = await signS3Request(credentials, {
      method: spec.method,
      url: url.toString(),
      headers: spec.headers ?? {},
      payloadHash: body === undefined ? EMPTY_SHA256 : sha256Hex(body),
      datetime: amzDate(now()),
    });
    const signal = AbortSignal.timeout(timeoutMs);
    let response: Response;
    try {
      response = await fetch(signed.url, {
        method: spec.method,
        headers: signed.headers,
        body: body === undefined ? null : body,
        signal,
        redirect: 'manual',
      });
    } catch (error) {
      const timedOut = signal.aborted;
      throw new S3Error({
        operation: spec.operation,
        key: spec.key,
        status: 0,
        code: timedOut ? 'Timeout' : 'NetworkError',
        message: timedOut ? `нет ответа за ${timeoutMs} мс` : undefined,
        cause: error,
      });
    }
    const ok = spec.ok.includes(response.status);
    try {
      const responseBody =
        spec.method === 'HEAD'
          ? Buffer.alloc(0)
          : ok
            ? await readBody(spec, response)
            : Buffer.from(await response.arrayBuffer());
      return { status: response.status, headers: response.headers, body: responseBody };
    } catch (error) {
      if (error instanceof S3Error) throw error;
      throw new S3Error({
        operation: spec.operation,
        key: spec.key,
        status: 0,
        code: signal.aborted ? 'Timeout' : 'NetworkError',
        message: 'ответ оборвался',
        cause: error,
      });
    }
  }

  /** Запрос с повторами: сеть, таймаут, 5xx, 429 (экспонента с джиттером). */
  async function send(spec: RequestSpec): Promise<RawResponse> {
    for (let attemptNo = 0; ; attemptNo++) {
      let failure: S3Error;
      try {
        const response = await attempt(spec);
        if (spec.ok.includes(response.status)) return response;
        failure = errorFromResponse(spec, response);
      } catch (error) {
        if (!(error instanceof S3Error)) throw error;
        failure = error;
      }
      if (!failure.retryable || attemptNo >= retries) throw failure;
      await sleep(retryBaseDelayMs * 2 ** attemptNo * (0.5 + Math.random()));
    }
  }

  function objectInfo(response: RawResponse): S3ObjectInfo {
    return {
      contentLength: Number(response.headers.get('content-length') ?? response.body.byteLength),
      contentType: response.headers.get('content-type') ?? undefined,
      etag: stripQuotes(response.headers.get('etag')),
    };
  }

  function putHeaders(options: S3PutOptions = {}): Record<string, string> {
    const headers: Record<string, string> = {};
    if (options.contentType) headers['content-type'] = options.contentType;
    if (options.cacheControl) headers['cache-control'] = options.cacheControl;
    return headers;
  }

  return {
    bucket: config.bucket,

    async putObject(key, body, options) {
      const response = await send({
        operation: 'put_object',
        method: 'PUT',
        key,
        headers: putHeaders(options),
        body,
        ok: [200],
      });
      return { etag: stripQuotes(response.headers.get('etag')) };
    },

    async getObject(key, options = {}) {
      const response = await send({
        operation: 'get_object',
        method: 'GET',
        key,
        ok: [200],
        ...(options.maxBytes === undefined ? {} : { maxBytes: options.maxBytes }),
      });
      return {
        ...objectInfo(response),
        contentLength: response.body.byteLength,
        body: response.body,
      };
    },

    async headObject(key) {
      const response = await send({
        operation: 'head_object',
        method: 'HEAD',
        key,
        ok: [200, 404],
      });
      return response.status === 404 ? null : objectInfo(response);
    },

    async deleteObject(key) {
      await send({ operation: 'delete_object', method: 'DELETE', key, ok: [200, 204, 404] });
    },

    async createMultipartUpload(key, options) {
      const response = await send({
        operation: 'create_multipart',
        method: 'POST',
        key,
        query: { uploads: '' },
        headers: putHeaders(options),
        ok: [200],
      });
      const uploadId = xmlText(response.body.toString('utf8'), 'UploadId');
      if (!uploadId) {
        throw new S3Error({
          operation: 'create_multipart',
          key,
          status: response.status,
          code: 'MalformedResponse',
          message: 'в ответе нет UploadId',
        });
      }
      return { uploadId };
    },

    async uploadPart(key, uploadId, partNumber, body) {
      assertPartNumber(partNumber);
      const response = await send({
        operation: 'upload_part',
        method: 'PUT',
        key,
        query: { partNumber: String(partNumber), uploadId },
        body,
        ok: [200],
      });
      const etag = stripQuotes(response.headers.get('etag'));
      if (etag === undefined) {
        throw new S3Error({
          operation: 'upload_part',
          key,
          status: response.status,
          code: 'MalformedResponse',
          message: 'в ответе нет ETag',
        });
      }
      return { etag };
    },

    async completeMultipartUpload(key, uploadId, parts) {
      const sorted = [...parts].sort((a, b) => a.partNumber - b.partNumber);
      const xml = `<CompleteMultipartUpload>${sorted
        .map(
          (part) =>
            `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>"${escapeXmlText(part.etag)}"</ETag></Part>`,
        )
        .join('')}</CompleteMultipartUpload>`;
      const response = await send({
        operation: 'complete_multipart',
        method: 'POST',
        key,
        query: { uploadId },
        headers: { 'content-type': 'application/xml' },
        body: xml,
        ok: [200],
      });
      const text = response.body.toString('utf8');
      // S3 может ответить 200 с <Error> в теле, если сборка упала после начала ответа. AWS
      // советует такой ответ повторять — отдаём его как 5xx (retryable).
      if (xmlText(text, 'Code') !== undefined && xmlBlocks(text, 'Error').length > 0) {
        throw errorFromResponse(
          { operation: 'complete_multipart', method: 'POST', key, ok: [200] },
          { ...response, status: 500 },
        );
      }
      return { etag: stripQuotes(xmlText(text, 'ETag')) };
    },

    async abortMultipartUpload(key, uploadId) {
      await send({
        operation: 'abort_multipart',
        method: 'DELETE',
        key,
        query: { uploadId },
        ok: [200, 204, 404],
      });
    },

    async listParts(key, uploadId) {
      const parts: S3Part[] = [];
      let marker: string | undefined;
      for (let page = 0; page < 100; page++) {
        const response = await send({
          operation: 'list_parts',
          method: 'GET',
          key,
          query: marker === undefined ? { uploadId } : { uploadId, 'part-number-marker': marker },
          ok: [200],
        });
        const xml = response.body.toString('utf8');
        for (const block of xmlBlocks(xml, 'Part')) {
          const partNumber = Number(xmlText(block, 'PartNumber'));
          const etag = stripQuotes(xmlText(block, 'ETag'));
          if (!Number.isInteger(partNumber) || etag === undefined) continue;
          const size = Number(xmlText(block, 'Size'));
          parts.push(Number.isFinite(size) ? { partNumber, etag, size } : { partNumber, etag });
        }
        marker = xmlText(xml, 'NextPartNumberMarker');
        if (xmlText(xml, 'IsTruncated') !== 'true' || !marker) break;
      }
      return parts;
    },

    async presign(request) {
      const expiresIn = request.expiresIn ?? S3_PRESIGN_DEFAULT_EXPIRES_S;
      if (!Number.isInteger(expiresIn) || expiresIn < 1 || expiresIn > S3_PRESIGN_MAX_EXPIRES_S) {
        throw new TypeError('S3: срок presigned URL — 1…604800 с');
      }
      if (request.operation === 'upload_part') assertPartNumber(request.partNumber);
      const method = presignMethod(request.operation);
      const headers: Record<string, string> =
        (request.operation === 'put_object' || request.operation === 'create_multipart') &&
        request.contentType
          ? { 'content-type': request.contentType }
          : {};
      const url = await presignS3Url(credentials, {
        method,
        url: objectUrl(request.key, presignQuery(request)).toString(),
        headers,
        expiresIn,
        datetime: amzDate(now()),
      });
      return { method, url, headers };
    },
  };
}
