import { describe, expect, it } from 'vitest';
import { describeDbError, redactConnectionSecrets } from '../src/errors.ts';

describe('redactConnectionSecrets', () => {
  it('скрывает пароль в URL и в keyword-формате, остальное оставляет', () => {
    expect(redactConnectionSecrets('postgres://tema:s3cr:et@db.local:5432/tema')).toBe(
      'postgres://tema:***@db.local:5432/tema',
    );
    expect(redactConnectionSecrets('host=db password=s3cret user=tema')).toBe(
      'host=db password=*** user=tema',
    );
    expect(redactConnectionSecrets("password='s3 cret' user=tema")).toBe('password=*** user=tema');
    expect(redactConnectionSecrets('postgres://tema@db.local/tema')).toBe(
      'postgres://tema@db.local/tema',
    );
  });
});

describe('describeDbError', () => {
  it('AggregateError с пустым message (pg и localhost): причины из errors', () => {
    const refused = (address: string) =>
      Object.assign(new Error(`connect ECONNREFUSED ${address}:5432`), { code: 'ECONNREFUSED' });
    const error = Object.assign(new AggregateError([refused('::1'), refused('127.0.0.1')], ''), {
      code: 'ECONNREFUSED',
    });

    expect(describeDbError(error)).toBe(
      'AggregateError (ECONNREFUSED): connect ECONNREFUSED ::1:5432; connect ECONNREFUSED 127.0.0.1:5432',
    );
  });

  it('цепочка cause, код ошибки PostgreSQL и пароль из текста', () => {
    const inner = new Error('connect to postgres://tema:s3cret@db:5432/tema failed');
    const outer = new Error('Connection terminated due to connection timeout', { cause: inner });
    const auth = Object.assign(new Error('password authentication failed for user "tema"'), {
      code: '28P01',
    });

    expect(describeDbError(outer)).toBe(
      'Connection terminated due to connection timeout; причина: connect to postgres://tema:***@db:5432/tema failed',
    );
    expect(describeDbError(auth)).toBe('password authentication failed for user "tema" (28P01)');
  });

  it('не Error и циклическая цепочка — без исключений', () => {
    expect(describeDbError('boom')).toBe('boom');
    expect(describeDbError(undefined)).toBe('undefined');
    const loop = new Error('loop');
    (loop as { cause?: unknown }).cause = loop;
    expect(describeDbError(loop)).toBe('loop; причина: …');
  });
});
