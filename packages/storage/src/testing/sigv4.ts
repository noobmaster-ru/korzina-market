import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

// Независимая от aws4fetch проверка AWS Signature V4 для S3 — на node:crypto, по спецификации
// (docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html и
// sigv4-query-string-auth.html). Ей пользуется fake-S3: клиент @tema/storage проверяется
// второй реализацией, а сама она — известными векторами AWS (test/sigv4.test.ts).

export interface SigV4Credentials {
  readonly accessKeyId: string;
  readonly secretAccessKey: string;
  readonly region: string;
}

/** Запрос, как его видит сервер: путь и query — СЫРЫЕ (как пришли), заголовки — в нижнем регистре. */
export interface SigV4Request {
  readonly method: string;
  /** Путь без query, как в строке запроса: `/bucket/uploads/a%20b.jpg`. */
  readonly rawPath: string;
  /** Query без «?», как в строке запроса (может быть пустой). */
  readonly rawQuery: string;
  readonly headers: Readonly<Record<string, string | undefined>>;
}

export type SigV4Result =
  | { readonly ok: true; readonly presigned: boolean; readonly payloadHash: string }
  | { readonly ok: false; readonly code: string; readonly reason: string };

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Пары query в порядке запроса: `a=1&b` → [['a','1'],['b','']]. */
export function parseRawQuery(rawQuery: string): Array<[string, string]> {
  if (rawQuery === '') return [];
  return rawQuery
    .split('&')
    .filter((part) => part !== '')
    .map((part) => {
      const eq = part.indexOf('=');
      const name = eq === -1 ? part : part.slice(0, eq);
      const value = eq === -1 ? '' : part.slice(eq + 1);
      return [safeDecode(name), safeDecode(value)];
    });
}

function canonicalQuery(pairs: ReadonlyArray<readonly [string, string]>): string {
  return pairs
    .map(([name, value]) => [encodeRfc3986(name), encodeRfc3986(value)] as const)
    .sort(([n1, v1], [n2, v2]) => (n1 < n2 ? -1 : n1 > n2 ? 1 : v1 < v2 ? -1 : v1 > v2 ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join('&');
}

function hmac(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data, 'utf8').digest();
}

function sha256Hex(data: string): string {
  return createHash('sha256').update(data, 'utf8').digest('hex');
}

/** Ключ подписи: HMAC-цепочка дата → регион → сервис → aws4_request. */
export function sigV4SigningKey(secret: string, date: string, region: string): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, date), region), 's3'), 'aws4_request');
}

export interface SigV4Parts {
  readonly canonicalRequest: string;
  readonly stringToSign: string;
  readonly signature: string;
}

/** Каноничный запрос, строка для подписи и подпись — по шагам спецификации. */
export function computeSigV4(
  request: SigV4Request,
  options: {
    readonly secretAccessKey: string;
    readonly region: string;
    readonly datetime: string;
    readonly signedHeaders: readonly string[];
    readonly payloadHash: string;
    /** Параметры query, которые не входят в подпись (X-Amz-Signature у presigned). */
    readonly excludeQuery?: readonly string[];
  },
): SigV4Parts {
  const exclude = new Set(options.excludeQuery ?? []);
  const pairs = parseRawQuery(request.rawQuery).filter(([name]) => !exclude.has(name));
  const canonicalHeaders = options.signedHeaders
    .map((name) => `${name}:${(request.headers[name] ?? '').trim().replace(/\s+/g, ' ')}\n`)
    .join('');
  const canonicalRequest = [
    request.method.toUpperCase(),
    // S3 не нормализует путь и не кодирует его второй раз: берём как пришёл.
    request.rawPath === '' ? '/' : request.rawPath,
    canonicalQuery(pairs),
    canonicalHeaders,
    options.signedHeaders.join(';'),
    options.payloadHash,
  ].join('\n');
  const date = options.datetime.slice(0, 8);
  const scope = `${date}/${options.region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    options.datetime,
    scope,
    sha256Hex(canonicalRequest),
  ].join('\n');
  const signature = createHmac(
    'sha256',
    sigV4SigningKey(options.secretAccessKey, date, options.region),
  )
    .update(stringToSign, 'utf8')
    .digest('hex');
  return { canonicalRequest, stringToSign, signature };
}

function sameHex(a: string, b: string): boolean {
  const left = Buffer.from(a, 'utf8');
  const right = Buffer.from(b, 'utf8');
  return left.length === right.length && timingSafeEqual(left, right);
}

function parseAmzDate(value: string): number | null {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (m === null) return null;
  const [year, month, day, hour, minute, second] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return Date.UTC(year, month - 1, day, hour, minute, second);
}

const fail = (code: string, reason: string): SigV4Result => ({ ok: false, code, reason });

/**
 * Проверяет подпись запроса: заголовок `Authorization` или presigned query (`X-Amz-Signature`).
 * `now` — для срока presigned URL (`X-Amz-Date` + `X-Amz-Expires`).
 */
export function verifySigV4(
  request: SigV4Request,
  credentials: SigV4Credentials,
  now: Date = new Date(),
): SigV4Result {
  const query = new Map(parseRawQuery(request.rawQuery));
  const authorization = request.headers.authorization;

  let credential: string;
  let signedHeaders: string[];
  let signature: string;
  let datetime: string;
  let payloadHash: string;
  let presigned: boolean;

  if (authorization !== undefined) {
    const m =
      /^AWS4-HMAC-SHA256\s+Credential=([^,\s]+),\s*SignedHeaders=([^,\s]+),\s*Signature=([0-9a-f]{64})$/.exec(
        authorization.trim(),
      );
    if (m === null) return fail('AuthorizationHeaderMalformed', 'неверный формат Authorization');
    const [, credentialPart = '', signedPart = '', signaturePart = ''] = m;
    credential = credentialPart;
    signedHeaders = signedPart.split(';');
    signature = signaturePart;
    datetime = request.headers['x-amz-date'] ?? '';
    payloadHash = request.headers['x-amz-content-sha256'] ?? '';
    if (payloadHash === '') return fail('InvalidRequest', 'нет x-amz-content-sha256');
    presigned = false;
  } else if (query.has('X-Amz-Signature')) {
    if (query.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256') {
      return fail('AuthorizationQueryParametersError', 'X-Amz-Algorithm');
    }
    credential = query.get('X-Amz-Credential') ?? '';
    signedHeaders = (query.get('X-Amz-SignedHeaders') ?? '').split(';');
    signature = query.get('X-Amz-Signature') ?? '';
    datetime = query.get('X-Amz-Date') ?? '';
    payloadHash = 'UNSIGNED-PAYLOAD';
    presigned = true;
    const expires = Number(query.get('X-Amz-Expires'));
    const issued = parseAmzDate(datetime);
    if (!Number.isInteger(expires) || expires < 1 || expires > 604_800 || issued === null) {
      return fail('AuthorizationQueryParametersError', 'X-Amz-Expires или X-Amz-Date');
    }
    if (now.getTime() > issued + expires * 1000) return fail('AccessDenied', 'Request has expired');
  } else {
    return fail('AccessDenied', 'запрос без подписи');
  }

  const [accessKeyId, date, region, service, terminator] = credential.split('/');
  if (accessKeyId !== credentials.accessKeyId) {
    return fail('InvalidAccessKeyId', 'неизвестный ключ доступа');
  }
  if (
    region !== credentials.region ||
    service !== 's3' ||
    terminator !== 'aws4_request' ||
    date !== datetime.slice(0, 8)
  ) {
    return fail('AuthorizationHeaderMalformed', 'неверная область подписи');
  }
  if (!signedHeaders.includes('host')) {
    return fail('AuthorizationHeaderMalformed', 'host не подписан');
  }
  const expected = computeSigV4(request, {
    secretAccessKey: credentials.secretAccessKey,
    region: credentials.region,
    datetime,
    signedHeaders,
    payloadHash,
    excludeQuery: presigned ? ['X-Amz-Signature'] : [],
  });
  if (!sameHex(expected.signature, signature)) {
    return fail('SignatureDoesNotMatch', 'подпись не совпала');
  }
  return { ok: true, presigned, payloadHash };
}
