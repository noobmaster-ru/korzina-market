// Тестовые помощники @tema/storage: локальный S3 с проверкой подписи SigV4. Только для тестов
// (worker, api): импорт — `@tema/storage/testing`, в прод-бандл не попадает.
export {
  createFakeS3,
  type FakeS3,
  type FakeS3Object,
  type FakeS3Options,
  type FakeS3Request,
} from './testing/fake-s3.ts';
export {
  computeSigV4,
  parseRawQuery,
  type SigV4Credentials,
  type SigV4Parts,
  type SigV4Request,
  type SigV4Result,
  sigV4SigningKey,
  verifySigV4,
} from './testing/sigv4.ts';
