// Storybook для харнесса визуальной сверки: найти работающий стенд или поднять свой
// (`storybook dev` на свободном порту) и прочитать список историй из index.json.
import { type ChildProcess, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PACKAGE_DIR } from '../lib/paths.ts';
import { VISUAL_TAG } from './shared.ts';

/** Адрес `pnpm --filter @tema/ui storybook`; его харнесс переиспользует, если стенд уже поднят. */
export const DEFAULT_STORYBOOK_URL = 'http://127.0.0.1:6006';

/**
 * Стенд для `test:visual`: STORYBOOK_URL или свой `storybook dev` Playwright на отдельном
 * порту (VISUAL_STORYBOOK_PORT, по умолчанию 6116), чтобы не мешать ручному стенду на 6006.
 */
export function playwrightStorybook(): { url: string; port: number; external: boolean } {
  const port = Number(process.env.VISUAL_STORYBOOK_PORT ?? 6116);
  const external = process.env.STORYBOOK_URL;
  return external
    ? { url: trimSlash(external), port, external: true }
    : { url: `http://127.0.0.1:${port}`, port, external: false };
}

/**
 * Окружение `storybook dev` харнесса: без браузера и телеметрии; без предупреждения Node 26
 * о `module.register()` (его вызывает сам Storybook 10.6).
 */
export const STORYBOOK_ENV = {
  BROWSER: 'none',
  STORYBOOK_DISABLE_TELEMETRY: '1',
  NODE_OPTIONS: [process.env.NODE_OPTIONS, '--disable-warning=DEP0205'].filter(Boolean).join(' '),
};

/** Запись index.json Storybook 10 (поля, которые нужны харнессу). */
export interface StoryIndexEntry {
  type: 'story' | 'docs';
  id: string;
  name: string;
  title: string;
  importPath: string;
  tags?: string[];
}

export interface StorybookServer {
  /** Базовый адрес без завершающего `/`. */
  url: string;
  /** `true`, если стенд поднял харнесс (и `stop()` его погасит). */
  owned: boolean;
  stop(): Promise<void>;
}

export interface EnsureStorybookOptions {
  /** Явный адрес стенда; по умолчанию — STORYBOOK_URL, затем DEFAULT_STORYBOOK_URL. */
  url?: string;
  /** Куда писать вывод поднятого стенда (по умолчанию — никуда, хвост попадёт в ошибку). */
  log?: (line: string) => void;
  /** Сколько ждать старта своего стенда, мс. */
  startTimeoutMs?: number;
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/** URL изолированного кадра истории (без UI Storybook). */
export function storyUrl(baseUrl: string, storyId: string): string {
  return `${trimSlash(baseUrl)}/iframe.html?id=${encodeURIComponent(storyId)}&viewMode=story`;
}

export async function isStorybookUp(baseUrl: string, timeoutMs = 2000): Promise<boolean> {
  try {
    const res = await fetch(`${trimSlash(baseUrl)}/index.json`, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    await res.body?.cancel();
    return res.ok;
  } catch {
    return false;
  }
}

/** Истории стенда (без docs-страниц) в порядке index.json. */
export async function fetchStories(baseUrl: string): Promise<StoryIndexEntry[]> {
  const res = await fetch(`${trimSlash(baseUrl)}/index.json`, {
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) throw new Error(`Storybook ${baseUrl}: index.json ответил ${res.status}`);
  const index = (await res.json()) as { entries?: Record<string, StoryIndexEntry> };
  return Object.values(index.entries ?? {}).filter((entry) => entry.type === 'story');
}

/** Истории с тегом `visual` — кандидаты на визуальную сверку. */
export async function fetchVisualStories(baseUrl: string): Promise<StoryIndexEntry[]> {
  return (await fetchStories(baseUrl)).filter((entry) => entry.tags?.includes(VISUAL_TAG));
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('Не удалось получить свободный порт')),
      );
    });
  });
}

function storybookBin(): string {
  const require = createRequire(import.meta.url);
  const pkgPath = require.resolve('storybook/package.json');
  const pkg = require(pkgPath) as { bin: string | Record<string, string> };
  const bin = typeof pkg.bin === 'string' ? pkg.bin : (pkg.bin.storybook ?? pkg.bin.sb);
  if (!bin) throw new Error('В пакете storybook не найден bin');
  return join(dirname(pkgPath), bin);
}

/** Аргументы `storybook dev` для харнесса: только 127.0.0.1, ровно этот порт, без интерактива. */
function devArgs(port: number): string[] {
  return [
    'dev',
    '--port',
    String(port),
    '--host',
    '127.0.0.1',
    '--exact-port',
    '--ci',
    '--no-open',
    '--no-version-updates',
  ];
}

/** Команда оболочки для webServer Playwright: тот же `storybook dev`, что поднимает харнесс. */
export function storybookDevCommand(port: number): string {
  const quote = (arg: string) => `'${arg.replaceAll("'", `'\\''`)}'`;
  return [process.execPath, storybookBin(), ...devArgs(port)].map(quote).join(' ');
}

/** Гасит всю группу процессов стенда (Vite и его воркеры живут в ней же). */
function killGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.kill(-child.pid, signal);
  } catch {
    // Группа уже завершилась.
  }
}

/**
 * Поднимает `storybook dev` на свободном порту 127.0.0.1 и ждёт index.json.
 * Процесс — в своей группе (detached), чтобы `stop()` и Ctrl+C гасили его целиком.
 */
export async function startStorybook(
  options: Omit<EnsureStorybookOptions, 'url'> & { port?: number } = {},
): Promise<StorybookServer> {
  const port = options.port ?? (await freePort());
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [storybookBin(), ...devArgs(port)], {
    // Корень пакета @tema/ui: конфиг стенда — .storybook/.
    cwd: PACKAGE_DIR,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...STORYBOOK_ENV },
  });

  const tail: string[] = [];
  const onData = (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      tail.push(line);
      if (tail.length > 60) tail.shift();
      options.log?.(line);
    }
  };
  child.stdout?.on('data', onData);
  child.stderr?.on('data', onData);
  const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));

  // Харнесс упал или его прервали — стенд не должен остаться сиротой.
  const onExit = () => killGroup(child, 'SIGKILL');
  const onSignal = (signal: NodeJS.Signals) => {
    killGroup(child, 'SIGTERM');
    process.exit(signal === 'SIGINT' ? 130 : 143);
  };
  process.once('exit', onExit);
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);

  let stopped = false;
  const stop = async () => {
    if (stopped) return;
    stopped = true;
    process.off('exit', onExit);
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    killGroup(child, 'SIGTERM');
    const done = await Promise.race([exited.then(() => true), delay(5000, false)]);
    if (!done) killGroup(child, 'SIGKILL');
  };

  const deadline = Date.now() + (options.startTimeoutMs ?? 180_000);
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      await stop();
      throw new Error(
        `storybook dev завершился (код ${child.exitCode ?? child.signalCode}):\n${tail.join('\n')}`,
      );
    }
    if (await isStorybookUp(url, 1000)) return { url, owned: true, stop };
    await delay(500);
  }
  await stop();
  throw new Error(`storybook dev не поднялся за отведённое время на ${url}:\n${tail.join('\n')}`);
}

/**
 * Стенд для снимков: явный адрес (опция или STORYBOOK_URL) обязан отвечать; иначе берём уже
 * запущенный `pnpm --filter @tema/ui storybook` на :6006 или поднимаем свой.
 */
export async function ensureStorybook(
  options: EnsureStorybookOptions = {},
): Promise<StorybookServer> {
  const explicit = options.url ?? process.env.STORYBOOK_URL;
  const noop = async () => {};
  if (explicit) {
    if (await isStorybookUp(explicit))
      return { url: trimSlash(explicit), owned: false, stop: noop };
    throw new Error(`Storybook ${explicit} не отвечает (${trimSlash(explicit)}/index.json)`);
  }
  if (await isStorybookUp(DEFAULT_STORYBOOK_URL)) {
    return { url: DEFAULT_STORYBOOK_URL, owned: false, stop: noop };
  }
  return startStorybook(options);
}
