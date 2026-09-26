import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { DEV_TELEGRAM_USER } from '@tema/db';
import { createTelegramAuth } from '@tema/telegram';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BOT_TOKEN } from './helpers.ts';

const run = promisify(execFile);
const SCRIPT = fileURLToPath(new URL('../scripts/dev-init-data.ts', import.meta.url));

let dir: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tema-dev-init-data-'));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

function runScript(out: string, env: Record<string, string | undefined>) {
  const { BOT_TOKEN: _token, NODE_ENV: _env, ...base } = process.env;
  return run(process.execPath, [SCRIPT, '--out', out], { env: { ...base, ...env } });
}

describe('scripts/dev-init-data.ts', () => {
  it('пишет VITE_DEV_INIT_DATA, которую API принимает, и сохраняет прочие переменные', async () => {
    const out = join(dir, '.env.local');
    await writeFile(out, 'VITE_OTHER=1\nVITE_DEV_INIT_DATA=old\n');

    const { stdout } = await runScript(out, { BOT_TOKEN });
    expect(stdout).toContain('VITE_DEV_INIT_DATA записан');

    const lines = (await readFile(out, 'utf8')).trimEnd().split('\n');
    expect(lines[0]).toBe('VITE_OTHER=1');
    expect(lines).toHaveLength(2);
    const initData = lines[1]?.replace(/^VITE_DEV_INIT_DATA=/, '') ?? '';
    expect(initData).not.toBe('old');
    // В stdout initData не печатается.
    expect(stdout).not.toContain(initData);

    const verified = await createTelegramAuth({ botToken: BOT_TOKEN }).verify(initData);
    expect(verified).toMatchObject({
      ok: true,
      identity: { externalId: DEV_TELEGRAM_USER.id, username: DEV_TELEGRAM_USER.username },
    });
    // Парсер initData в @tma.js/sdk требует поле signature.
    expect(new URLSearchParams(initData).get('signature')).toBeTruthy();
  });

  it('без BOT_TOKEN — ошибка, файл не создаётся', async () => {
    const out = join(dir, 'missing-token.env');
    await expect(runScript(out, {})).rejects.toMatchObject({ code: 1 });
    await expect(stat(out)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('в production не запускается', async () => {
    const out = join(dir, 'prod.env');
    await expect(runScript(out, { BOT_TOKEN, NODE_ENV: 'production' })).rejects.toMatchObject({
      code: 1,
    });
    await expect(stat(out)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});
