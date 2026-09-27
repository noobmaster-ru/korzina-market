import { describe, expect, it } from 'vitest';
import { presignS3Url, signS3Request } from '../src/s3.ts';
import { computeSigV4, verifySigV4 } from '../src/testing/sigv4.ts';

// Известные векторы AWS Signature V4 для S3 из документации AWS:
// «Signature Calculations for the Authorization Header: Transferring Payload in a Single Chunk»
// (примеры GET Object, PUT Object, GET Bucket Lifecycle, Get Bucket) и «Authenticating
// Requests: Using Query Parameters» (presigned GET). Ключи — примерные ключи из документации.
const AWS = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
  region: 'us-east-1',
};
const DATETIME = '20130524T000000Z';
const HOST = 'examplebucket.s3.amazonaws.com';
const EMPTY = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

const VECTORS = [
  {
    name: 'GET Object с Range',
    method: 'GET',
    rawPath: '/test.txt',
    rawQuery: '',
    headers: { range: 'bytes=0-9' },
    payloadHash: EMPTY,
    signature: 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41',
  },
  {
    name: 'PUT Object (ключ с «$», storage class, Date)',
    method: 'PUT',
    rawPath: '/test%24file.text',
    rawQuery: '',
    headers: {
      date: 'Fri, 24 May 2013 00:00:00 GMT',
      'x-amz-storage-class': 'REDUCED_REDUNDANCY',
    },
    payloadHash: '44ce7dd67c959e0d3524ffac1771dfbba87d2b6b4b4e99e42034a8b803f8b072',
    signature: '98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd',
  },
  {
    name: 'GET Bucket Lifecycle (?lifecycle)',
    method: 'GET',
    rawPath: '/',
    rawQuery: 'lifecycle',
    headers: {},
    payloadHash: EMPTY,
    signature: 'fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543',
  },
  {
    name: 'Get Bucket (?max-keys=2&prefix=J)',
    method: 'GET',
    rawPath: '/',
    rawQuery: 'max-keys=2&prefix=J',
    headers: {},
    payloadHash: EMPTY,
    signature: '34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7',
  },
] as const;

function withAmzHeaders(headers: Readonly<Record<string, string>>, payloadHash: string) {
  return { host: HOST, ...headers, 'x-amz-content-sha256': payloadHash, 'x-amz-date': DATETIME };
}

describe('SigV4: независимая проверка (fake-S3) на векторах AWS', () => {
  for (const vector of VECTORS) {
    it(vector.name, () => {
      const headers = withAmzHeaders(vector.headers, vector.payloadHash);
      const signedHeaders = Object.keys(headers).sort();
      const { signature } = computeSigV4(
        { method: vector.method, rawPath: vector.rawPath, rawQuery: vector.rawQuery, headers },
        {
          secretAccessKey: AWS.secretAccessKey,
          region: AWS.region,
          datetime: DATETIME,
          signedHeaders,
          payloadHash: vector.payloadHash,
        },
      );
      expect(signature).toBe(vector.signature);

      const authorization = `AWS4-HMAC-SHA256 Credential=${AWS.accessKeyId}/20130524/us-east-1/s3/aws4_request,SignedHeaders=${signedHeaders.join(';')},Signature=${vector.signature}`;
      const request = {
        method: vector.method,
        rawPath: vector.rawPath,
        rawQuery: vector.rawQuery,
        headers: { ...headers, authorization },
      };
      expect(verifySigV4(request, AWS)).toMatchObject({ ok: true, presigned: false });
      const broken = { ...request, headers: { ...request.headers, host: 'other.example' } };
      expect(verifySigV4(broken, AWS)).toMatchObject({ ok: false, code: 'SignatureDoesNotMatch' });
    });
  }
});

describe('SigV4: клиент @tema/storage (aws4fetch) на векторах AWS', () => {
  for (const vector of VECTORS) {
    it(vector.name, async () => {
      const query = vector.rawQuery === '' ? '' : `?${vector.rawQuery}`;
      const { headers } = await signS3Request(AWS, {
        method: vector.method,
        url: `https://${HOST}${vector.rawPath}${query}`,
        headers: vector.headers,
        payloadHash: vector.payloadHash,
        datetime: DATETIME,
      });
      expect(headers.get('authorization')).toMatch(new RegExp(`Signature=${vector.signature}$`));
    });
  }

  it('presigned GET /test.txt на сутки', async () => {
    const url = new URL(
      await presignS3Url(AWS, {
        method: 'GET',
        url: `https://${HOST}/test.txt`,
        expiresIn: 86_400,
        datetime: DATETIME,
      }),
    );
    expect(url.searchParams.get('X-Amz-Signature')).toBe(
      'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
    expect(url.searchParams.get('X-Amz-SignedHeaders')).toBe('host');
    expect(url.searchParams.get('X-Amz-Credential')).toBe(
      'AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request',
    );

    // Та же подпись проходит независимую проверку — пока не истёк срок.
    const request = {
      method: 'GET',
      rawPath: url.pathname,
      rawQuery: url.search.slice(1),
      headers: { host: HOST },
    };
    expect(verifySigV4(request, AWS, new Date('2013-05-24T12:00:00Z'))).toMatchObject({
      ok: true,
      presigned: true,
    });
    expect(verifySigV4(request, AWS, new Date('2013-05-25T00:00:01Z'))).toMatchObject({
      ok: false,
      code: 'AccessDenied',
    });
  });
});
