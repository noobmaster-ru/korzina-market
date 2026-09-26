import { GrammyError, HttpError } from 'grammy';
import { describe, expect, it } from 'vitest';
import { serializeError } from '../src/logger.ts';
import { BOT_TOKEN, memoryLogger } from './helpers.ts';

const TOKEN_URL = `https://tg-relay.example.ru/bot${BOT_TOKEN}/sendMessage`;

describe('логгер бота: токен не попадает в логи (§13.2, §13.4)', () => {
  it('HttpError grammY: токен во вложенной ошибке, её стеке и cause', () => {
    const inner = new Error(`request to ${TOKEN_URL} failed`, {
      cause: new Error(`connect ETIMEDOUT ${encodeURIComponent(TOKEN_URL)}`),
    });
    const error = new HttpError("Network request for 'sendMessage' failed!", inner);
    const log = memoryLogger();

    log.logger.error({ err: error }, 'сбой');

    const text = log.text();
    expect(text).not.toContain(BOT_TOKEN);
    expect(text).not.toContain(encodeURIComponent(BOT_TOKEN));
    expect(text).toContain('ETIMEDOUT');
    const [record] = log.records();
    expect(record?.err).toMatchObject({
      type: 'HttpError',
      error: { message: expect.any(String) },
    });
  });

  it('GrammyError: сохраняет method, error_code, description и parameters, но не payload', () => {
    const error = new GrammyError(
      "Call to 'sendMessage' failed!",
      {
        ok: false,
        error_code: 429,
        description: 'Too Many Requests: retry after 5',
        parameters: { retry_after: 5 },
      },
      'sendMessage',
      { chat_id: 42, text: 'личные данные пользователя' },
    );

    const out = serializeError(error, BOT_TOKEN);

    expect(out).toMatchObject({
      type: 'GrammyError',
      method: 'sendMessage',
      error_code: 429,
      description: 'Too Many Requests: retry after 5',
      parameters: { retry_after: 5 },
    });
    expect(JSON.stringify(out)).not.toContain('личные данные');
  });

  it('последний рубеж: токен вычищается из любого поля и из текста сообщения', () => {
    const log = memoryLogger();
    log.logger.warn({ url: TOKEN_URL, nested: { token: BOT_TOKEN } }, `запрос ${TOKEN_URL}`);
    log.logger.error(new Error(`упал ${TOKEN_URL}`));

    expect(log.lines).toHaveLength(2);
    expect(log.text()).not.toContain(BOT_TOKEN);
    expect(log.text()).toContain('bot***');
  });

  it('не-Error тоже сериализуется безопасно', () => {
    const out = serializeError(`строка с ${BOT_TOKEN}`, BOT_TOKEN);
    expect(JSON.stringify(out)).not.toContain(BOT_TOKEN);
  });
});
