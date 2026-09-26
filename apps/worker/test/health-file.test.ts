import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pino from 'pino';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HEALTH_FILE_INTERVAL_MS, startHealthFile } from '../src/health-file.ts';

// Контракт healthcheck (Dockerfile, §13.3): файл обновляется, пока приложение здорово,
// и перестаёт обновляться при остановке или когда приложение нездорово.

function capture() {
  const lines: string[] = [];
  const logger = pino({ level: 'debug' }, { write: (line: string) => void lines.push(line) });
  return { logger, text: () => lines.join('') };
}

const mtime = (path: string): Promise<number | null> =>
  stat(path).then(
    (s) => s.mtimeMs,
    () => null,
  );

describe('startHealthFile', () => {
  let dir: string;
  let path: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'tema-health-'));
    path = join(dir, 'health');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('период по умолчанию — 15 с (порог свежести в HEALTHCHECK — 60 с)', () => {
    expect(HEALTH_FILE_INTERVAL_MS).toBe(15_000);
  });

  it('пишет сразу и затем по таймеру, пока здорово', async () => {
    const health = startHealthFile({
      path,
      isHealthy: () => true,
      logger: capture().logger,
      intervalMs: 30,
    });
    try {
      await expect.poll(() => mtime(path)).not.toBeNull();
      const first = await mtime(path);
      await expect.poll(() => mtime(path)).toBeGreaterThan(first as number);
      expect(await readFile(path, 'utf8')).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z\n$/);
    } finally {
      await health.stop();
    }
  });

  it('нездорово — файл не создаётся и не обновляется', async () => {
    let healthy = false;
    const health = startHealthFile({
      path,
      isHealthy: () => healthy,
      logger: capture().logger,
      intervalMs: 20,
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await mtime(path)).toBeNull();

      healthy = true;
      await expect.poll(() => mtime(path)).not.toBeNull();
      healthy = false;
      await health.beat();
      const last = await mtime(path);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await mtime(path)).toBe(last);
    } finally {
      await health.stop();
    }
  });

  it('после stop() файл больше не меняется, stop() идемпотентен', async () => {
    const health = startHealthFile({
      path,
      isHealthy: () => true,
      logger: capture().logger,
      intervalMs: 10,
    });
    await expect.poll(() => mtime(path)).not.toBeNull();
    await health.stop();
    const stopped = await mtime(path);
    await health.beat();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(await mtime(path)).toBe(stopped);
    await health.stop();
  });

  it('ошибка записи — одна запись в лог на серию и info при восстановлении', async () => {
    const log = capture();
    // Каталога ещё нет: запись падает с ENOENT.
    const nested = join(dir, 'missing', 'health');
    const health = startHealthFile({
      path: nested,
      isHealthy: () => true,
      logger: log.logger,
      intervalMs: 10,
    });
    try {
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(log.text().match(/не удалось обновить файл healthcheck/g)).toHaveLength(1);

      await mkdir(join(dir, 'missing'));
      await expect.poll(() => mtime(nested)).not.toBeNull();
      await expect.poll(() => log.text()).toContain('health: файл снова обновляется');
    } finally {
      await health.stop();
    }
  });

  it('код совпадает с копией в apps/bot (различаться могут только //-комментарии)', async () => {
    const code = async (url: URL) =>
      (await readFile(url, 'utf8'))
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('//'))
        .join('\n');
    const own = await code(new URL('../src/health-file.ts', import.meta.url));
    const copy = await code(new URL('../../bot/src/health-file.ts', import.meta.url));
    expect(own).toBe(copy);
  });

  it('путь не задан (dev) — ничего не делает', async () => {
    const health = startHealthFile({
      path: undefined,
      isHealthy: () => true,
      logger: capture().logger,
    });
    await health.beat();
    await health.stop();
    expect(await mtime(path)).toBeNull();
  });
});
