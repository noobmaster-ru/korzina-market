import { describe, expect, it } from 'vitest';
import { redactBotToken, sanitizeError } from '../src/index.ts';
import { BOT_TOKEN } from './fixtures.ts';

describe('redactBotToken', () => {
  it('заменяет bot<token> в URL методов и файлов', () => {
    expect(redactBotToken(`https://relay.example/bot${BOT_TOKEN}/getMe`)).toBe(
      'https://relay.example/bot***/getMe',
    );
    expect(redactBotToken(`https://relay.example/file/bot${BOT_TOKEN}/photos/a.jpg`)).toBe(
      'https://relay.example/file/bot***/photos/a.jpg',
    );
  });

  it('ловит URL-кодированное двоеточие и токен без префикса', () => {
    const encoded = `/bot${encodeURIComponent(BOT_TOKEN)}/getMe`;
    expect(redactBotToken(encoded)).toBe('/bot***/getMe');
    expect(redactBotToken(`token=${BOT_TOKEN};`)).toBe('token=***;');
  });

  it('с известным токеном вычищает его в любой форме', () => {
    const odd = `prefix${BOT_TOKEN}suffix`;
    expect(redactBotToken(odd, BOT_TOKEN)).not.toContain(BOT_TOKEN);
  });

  it('не трогает текст без токена', () => {
    const text = 'Network request for getMe failed: connect ECONNREFUSED 127.0.0.1:443';
    expect(redactBotToken(text)).toBe(text);
  });
});

describe('sanitizeError', () => {
  it('чистит message, stack и цепочку cause, сохраняет name, code и status', () => {
    const inner = Object.assign(
      new Error(`request to https://relay.example/bot${BOT_TOKEN}/getMe failed`),
      { code: 'ECONNREFUSED' },
    );
    const outer = Object.assign(new TypeError(`fetch ${BOT_TOKEN} failed`, { cause: inner }), {
      status: 403,
      statusText: 'Forbidden',
    });

    const safe = sanitizeError(outer, BOT_TOKEN);

    expect(safe.name).toBe('TypeError');
    expect(safe.message).not.toContain(BOT_TOKEN);
    expect(safe.stack).not.toContain(BOT_TOKEN);
    expect(safe).toMatchObject({ status: 403, statusText: 'Forbidden' });
    const cause = safe.cause as Error & { code?: string };
    expect(cause.message).toBe('request to https://relay.example/bot***/getMe failed');
    expect(cause.code).toBe('ECONNREFUSED');
    // Оригинал не мутируем.
    expect(outer.message).toContain(BOT_TOKEN);
  });

  it('оборачивает не-Error в Error', () => {
    expect(sanitizeError(`oops bot${BOT_TOKEN}`).message).toBe('oops bot***');
  });
});
