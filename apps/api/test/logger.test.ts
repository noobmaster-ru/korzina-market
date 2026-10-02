import { describe, expect, it } from 'vitest';
import { REDACTED, redactUrl } from '../src/logger.ts';
import { createLogCapture } from './helpers.ts';

describe('createLogger: redaction (§13.4)', () => {
  it('вычищает заголовок Authorization, initData, токены и email', () => {
    const { logger, text } = createLogCapture();
    logger.info(
      {
        headers: { authorization: 'tma query_id=secret-init-data' },
        initData: 'user=secret-init-data',
        session: { token: 'secret-session-token' },
        payload: { user: { token: 'nested-secret' } },
        botToken: 'secret-bot-token',
        user: { email: 'secret@example.com' },
      },
      'проверка',
    );
    const output = text();
    for (const secret of [
      'secret-init-data',
      'secret-session-token',
      'nested-secret',
      'secret-bot-token',
      'secret@example.com',
    ]) {
      expect(output).not.toContain(secret);
    }
    expect(output).toContain(REDACTED);
  });

  it('URL запроса в логе — без секретных query-параметров', () => {
    expect(redactUrl('/pay/checkout?t=one-time-token&x=1')).toBe(
      `/pay/checkout?t=${encodeURIComponent(REDACTED)}&x=1`,
    );
    expect(redactUrl('/api/v1/search?q=%D1%87%D0%B0%D0%B9')).toBe(
      '/api/v1/search?q=%D1%87%D0%B0%D0%B9',
    );
    expect(redactUrl('/api/v1/bootstrap')).toBe('/api/v1/bootstrap');
    expect(redactUrl('/x?tgWebAppData=abc')).not.toContain('abc');
    expect(redactUrl('/x?shareId=private-basket&shareId=other-private')).not.toContain('private');
  });
});
