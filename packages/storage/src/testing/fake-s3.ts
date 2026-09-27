import { createHash, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { S3Config } from '../s3.ts';
import { escapeXmlText, xmlBlocks, xmlText } from '../s3-xml.ts';
import { parseRawQuery, type SigV4Credentials, verifySigV4 } from './sigv4.ts';

// Локальный S3 для тестов (без внешней сети, правило тестов этапа 1): HTTP-сервер на 127.0.0.1,
// path-style (`/<bucket>/<ключ>`), объекты в памяти. Каждый запрос проверяется независимой
// реализацией SigV4 (./sigv4.ts) — и с заголовком Authorization, и presigned, со сроком.
// Поддержано ровно то, чем пользуется клиент @tema/storage и Uppy: PUT/GET/HEAD/DELETE объекта,
// multipart (create, upload part, complete, abort, list parts), CORS для браузера.

export interface FakeS3Options {
  readonly accessKeyId?: string;
  readonly secretAccessKey?: string;
  readonly region?: string;
  /** Бакеты, которые «существуют». По умолчанию один: `tema-test`. */
  readonly buckets?: readonly string[];
  /** Часы для проверки срока presigned URL. */
  readonly now?: () => Date;
}

export interface FakeS3Object {
  readonly body: Buffer;
  readonly contentType: string | undefined;
  readonly cacheControl: string | undefined;
  /** ETag без кавычек. */
  readonly etag: string;
}

export interface FakeS3Request {
  readonly method: string;
  readonly bucket: string;
  readonly key: string;
  readonly query: Readonly<Record<string, string>>;
  readonly presigned: boolean;
  readonly status: number;
}

export interface FakeS3 extends AsyncDisposable {
  /** `http://127.0.0.1:<порт>`. */
  readonly endpoint: string;
  readonly credentials: SigV4Credentials;
  /** Конфиг `createS3Client` для бакета: path-style, быстрые повторы. */
  config(bucket?: string): S3Config;
  /** Журнал запросов (после проверки подписи и ответа). */
  readonly requests: FakeS3Request[];
  get(key: string, bucket?: string): FakeS3Object | undefined;
  /** Положить объект напрямую, минуя HTTP (подготовка теста). */
  put(key: string, body: Uint8Array | string, contentType?: string, bucket?: string): void;
  keys(bucket?: string): string[];
  /** Следующие `count` запросов получат `status` (по умолчанию 503 SlowDown) — проверка повторов. */
  failNext(count: number, status?: number): void;
  close(): Promise<void>;
}

interface Upload {
  readonly bucket: string;
  readonly key: string;
  readonly contentType: string | undefined;
  readonly parts: Map<number, { body: Buffer; etag: string }>;
}

const DEFAULT_BUCKET = 'tema-test';

function md5(data: Uint8Array): string {
  return createHash('md5').update(data).digest('hex');
}

function sha256Hex(data: Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

function xmlError(res: ServerResponse, status: number, code: string, message: string): void {
  const body = `<?xml version="1.0" encoding="UTF-8"?><Error><Code>${code}</Code><Message>${escapeXmlText(message)}</Message><RequestId>fake-${randomBytes(4).toString('hex')}</RequestId></Error>`;
  res.writeHead(status, { 'content-type': 'application/xml' });
  res.end(body);
}

/** Адрес fake-S3, по которому обратился клиент (заголовок Host), — для `Location`. */
function endpointOf(headers: Readonly<Record<string, string | undefined>>): string {
  return `http://${headers.host ?? '127.0.0.1'}`;
}

function xmlOk(res: ServerResponse, body: string): void {
  res.writeHead(200, { 'content-type': 'application/xml' });
  res.end(`<?xml version="1.0" encoding="UTF-8"?>${body}`);
}

export async function createFakeS3(options: FakeS3Options = {}): Promise<FakeS3> {
  const credentials: SigV4Credentials = {
    accessKeyId: options.accessKeyId ?? 'FAKEACCESSKEY0000001',
    secretAccessKey: options.secretAccessKey ?? 'fake-secret-key-NOT-SECRET-0000000000000',
    region: options.region ?? 'ru-1',
  };
  const buckets = new Set(options.buckets ?? [DEFAULT_BUCKET]);
  const firstBucket = [...buckets][0] ?? DEFAULT_BUCKET;
  const now = options.now ?? (() => new Date());
  const objects = new Map<string, FakeS3Object>();
  const uploads = new Map<string, Upload>();
  const requests: FakeS3Request[] = [];
  let failures: { count: number; status: number } = { count: 0, status: 503 };

  const id = (bucket: string, key: string) => `${bucket}/${key}`;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-expose-headers', 'ETag');
    const method = req.method ?? 'GET';
    if (method === 'OPTIONS') {
      res.writeHead(204, {
        'access-control-allow-methods': 'GET, HEAD, PUT, POST, DELETE',
        'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
        'access-control-max-age': '600',
      });
      res.end();
      return;
    }

    const rawUrl = req.url ?? '/';
    const q = rawUrl.indexOf('?');
    const rawPath = q === -1 ? rawUrl : rawUrl.slice(0, q);
    const rawQuery = q === -1 ? '' : rawUrl.slice(q + 1);
    const query = Object.fromEntries(parseRawQuery(rawQuery));
    const [bucketSegment = '', ...keySegments] = rawPath.replace(/^\//, '').split('/');
    const bucket = decodeURIComponent(bucketSegment);
    const key = keySegments.map((s) => decodeURIComponent(s)).join('/');
    const body = await readBody(req);

    const headers: Record<string, string | undefined> = {};
    for (const [name, value] of Object.entries(req.headers)) {
      headers[name] = Array.isArray(value) ? value.join(',') : value;
    }
    const auth = verifySigV4({ method, rawPath, rawQuery, headers }, credentials, now());
    const log = (status: number) =>
      requests.push({
        method,
        bucket,
        key,
        query,
        presigned: auth.ok && auth.presigned,
        status,
      });

    if (!auth.ok) {
      log(403);
      xmlError(res, 403, auth.code, auth.reason);
      return;
    }
    if (failures.count > 0) {
      failures = { ...failures, count: failures.count - 1 };
      log(failures.status);
      xmlError(
        res,
        failures.status,
        failures.status === 503 ? 'SlowDown' : 'InternalError',
        'fake',
      );
      return;
    }
    if (!buckets.has(bucket)) {
      log(404);
      xmlError(res, 404, 'NoSuchBucket', 'The specified bucket does not exist');
      return;
    }
    if (key === '') {
      log(400);
      xmlError(res, 400, 'InvalidRequest', 'операции с бакетом fake-S3 не поддерживает');
      return;
    }
    if (!auth.presigned && auth.payloadHash !== 'UNSIGNED-PAYLOAD') {
      if (auth.payloadHash !== sha256Hex(body)) {
        log(400);
        xmlError(res, 400, 'XAmzContentSHA256Mismatch', 'хеш тела не совпал');
        return;
      }
    }

    const status = route(method, bucket, key, query, headers, body, res);
    log(status);
  }

  function route(
    method: string,
    bucket: string,
    key: string,
    query: Record<string, string>,
    headers: Record<string, string | undefined>,
    body: Buffer,
    res: ServerResponse,
  ): number {
    const uploadId = query.uploadId;
    if (uploadId !== undefined) {
      const upload = uploads.get(uploadId);
      if (upload === undefined || upload.bucket !== bucket || upload.key !== key) {
        xmlError(res, 404, 'NoSuchUpload', 'The specified upload does not exist');
        return 404;
      }
      if (method === 'PUT') {
        const partNumber = Number(query.partNumber);
        if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10_000) {
          xmlError(res, 400, 'InvalidArgument', 'partNumber');
          return 400;
        }
        const etag = md5(body);
        upload.parts.set(partNumber, { body, etag });
        res.writeHead(200, { etag: `"${etag}"` });
        res.end();
        return 200;
      }
      if (method === 'GET') {
        const marker = Number(query['part-number-marker'] ?? 0);
        const max = Number(query['max-parts'] ?? 1000);
        const all = [...upload.parts.entries()]
          .sort(([a], [b]) => a - b)
          .filter(([n]) => n > marker);
        const page = all.slice(0, max);
        const truncated = all.length > page.length;
        const last = page.at(-1)?.[0];
        xmlOk(
          res,
          `<ListPartsResult><Bucket>${bucket}</Bucket><Key>${escapeXmlText(key)}</Key><UploadId>${uploadId}</UploadId><IsTruncated>${truncated}</IsTruncated>${
            truncated && last !== undefined
              ? `<NextPartNumberMarker>${last}</NextPartNumberMarker>`
              : ''
          }${page
            .map(
              ([n, part]) =>
                `<Part><PartNumber>${n}</PartNumber><ETag>&quot;${part.etag}&quot;</ETag><Size>${part.body.byteLength}</Size></Part>`,
            )
            .join('')}</ListPartsResult>`,
        );
        return 200;
      }
      if (method === 'DELETE') {
        uploads.delete(uploadId);
        res.writeHead(204);
        res.end();
        return 204;
      }
      if (method === 'POST') {
        const requested = xmlBlocks(body.toString('utf8'), 'Part').map((block) => ({
          partNumber: Number(xmlText(block, 'PartNumber')),
          etag: (xmlText(block, 'ETag') ?? '').replace(/^"+|"+$/g, ''),
        }));
        if (requested.length === 0) {
          xmlError(res, 400, 'MalformedXML', 'нет частей');
          return 400;
        }
        const chunks: Buffer[] = [];
        let previous = 0;
        for (const part of requested) {
          const stored = upload.parts.get(part.partNumber);
          if (part.partNumber <= previous) {
            xmlError(res, 400, 'InvalidPartOrder', 'части не по возрастанию');
            return 400;
          }
          if (stored === undefined || stored.etag !== part.etag) {
            xmlError(res, 400, 'InvalidPart', `часть ${part.partNumber}`);
            return 400;
          }
          previous = part.partNumber;
          chunks.push(stored.body);
        }
        const etag = `${md5(Buffer.concat(requested.map((p) => Buffer.from(p.etag, 'hex'))))}-${requested.length}`;
        objects.set(id(bucket, key), {
          body: Buffer.concat(chunks),
          contentType: upload.contentType,
          cacheControl: undefined,
          etag,
        });
        uploads.delete(uploadId);
        // Location — как у S3 при path-style: без него S3mini из @uppy/aws-s3 6 считает
        // загрузку неудачной («CompleteMultipartUpload response missing Location or Key»).
        const location = `${endpointOf(headers)}/${[bucket, ...key.split('/')].map(encodeURIComponent).join('/')}`;
        xmlOk(
          res,
          `<CompleteMultipartUploadResult><Location>${escapeXmlText(location)}</Location><Bucket>${bucket}</Bucket><Key>${escapeXmlText(key)}</Key><ETag>&quot;${etag}&quot;</ETag></CompleteMultipartUploadResult>`,
        );
        return 200;
      }
      xmlError(res, 405, 'MethodNotAllowed', method);
      return 405;
    }

    if (method === 'POST' && 'uploads' in query) {
      const newId = randomBytes(12).toString('hex');
      uploads.set(newId, { bucket, key, contentType: headers['content-type'], parts: new Map() });
      xmlOk(
        res,
        `<InitiateMultipartUploadResult><Bucket>${bucket}</Bucket><Key>${escapeXmlText(key)}</Key><UploadId>${newId}</UploadId></InitiateMultipartUploadResult>`,
      );
      return 200;
    }

    const stored = objects.get(id(bucket, key));
    switch (method) {
      case 'PUT': {
        const etag = md5(body);
        objects.set(id(bucket, key), {
          body,
          contentType: headers['content-type'],
          cacheControl: headers['cache-control'],
          etag,
        });
        res.writeHead(200, { etag: `"${etag}"` });
        res.end();
        return 200;
      }
      case 'GET':
      case 'HEAD': {
        if (stored === undefined) {
          if (method === 'HEAD') {
            res.writeHead(404);
            res.end();
          } else {
            xmlError(res, 404, 'NoSuchKey', 'The specified key does not exist.');
          }
          return 404;
        }
        res.writeHead(200, {
          'content-length': String(stored.body.byteLength),
          etag: `"${stored.etag}"`,
          ...(stored.contentType ? { 'content-type': stored.contentType } : {}),
          ...(stored.cacheControl ? { 'cache-control': stored.cacheControl } : {}),
        });
        res.end(method === 'HEAD' ? undefined : stored.body);
        return 200;
      }
      case 'DELETE':
        objects.delete(id(bucket, key));
        res.writeHead(204);
        res.end();
        return 204;
      default:
        xmlError(res, 405, 'MethodNotAllowed', method);
        return 405;
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      if (!res.headersSent) xmlError(res, 500, 'InternalError', String(error));
      else res.destroy();
    });
  });
  // keep-alive соединения fetch не должны держать close() до таймаута.
  server.keepAliveTimeout = 1_000;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const endpoint = `http://127.0.0.1:${port}`;

  const close = async (): Promise<void> => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  };

  return {
    endpoint,
    credentials,
    config: (bucket = firstBucket) => ({
      endpoint,
      region: credentials.region,
      bucket,
      accessKeyId: credentials.accessKeyId,
      secretAccessKey: credentials.secretAccessKey,
      forcePathStyle: true,
      retryBaseDelayMs: 5,
      timeoutMs: 5_000,
    }),
    requests,
    get: (key, bucket = firstBucket) => objects.get(id(bucket, key)),
    put: (key, body, contentType, bucket = firstBucket) => {
      const buffer = Buffer.from(body);
      objects.set(id(bucket, key), {
        body: buffer,
        contentType,
        cacheControl: undefined,
        etag: md5(buffer),
      });
    },
    keys: (bucket = firstBucket) =>
      [...objects.keys()]
        .filter((k) => k.startsWith(`${bucket}/`))
        .map((k) => k.slice(bucket.length + 1))
        .sort(),
    failNext: (count, status = 503) => {
      failures = { count, status };
    },
    close,
    [Symbol.asyncDispose]: close,
  };
}
