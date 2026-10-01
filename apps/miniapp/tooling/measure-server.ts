// Прод-сборка для замеров Lighthouse (PLAN §5.3, §18 п. 4): dist/ отдаётся как у Caddy
// (infra/caddy/Caddyfile.prod) — index.html с no-cache и ETag на любом пути приложения, ассеты
// с хешем — immutable, текст сжат gzip; API старта и картинки — из мока E2E (e2e/mock-api.ts).
// Только для замеров: без TLS и CSP.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { bootstrap, HOT, PIXEL } from '../e2e/mock-api.ts';

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
};

const IMMUTABLE = 'public, max-age=31536000, immutable';

/**
 * Транспорт клиента Telegram для Android (как его видит tma.js и шаг 0 §5.2): без него `init()`
 * вне Telegram бросает UnknownEnvError, и приложение стартует без bootstrap. Ответов клиента нет —
 * монтирование SDK доходит до таймаутов, рендер их не ждёт (src/platform/init.ts).
 */
const TELEGRAM_TRANSPORT = '<script>window.TelegramWebviewProxy={postEvent:function(){}}</script>';

export interface MeasureServerOptions {
  /** Каталог сборки (apps/miniapp/dist). */
  dist: string;
  /**
   * Время ответа bootstrap на сервере: типичное, 50 мс (решение заказчика 29.09.2026). p95 < 150 мс —
   * отдельный бюджет сервера (§5.3): с ним повторный LCP на раннере CI упирался в бюджет 1,5 с.
   */
  bootstrapDelayMs?: number;
  /** Доступ пользователя: с доступом — InfoCard [9294], без — SubscribeCard и «Горячие» [9326]. */
  access?: 'trial' | 'inactive';
}

export interface MeasureServer {
  origin: string;
  close(): Promise<void>;
}

interface StaticFile {
  body: Buffer;
  gzip: Buffer;
  etag: string;
  type: string;
}

export async function startMeasureServer({
  dist,
  bootstrapDelayMs = 50,
  access = 'trial',
}: MeasureServerOptions): Promise<MeasureServer> {
  const root = normalize(dist);
  const cache = new Map<string, StaticFile | null>();

  const load = async (relative: string): Promise<StaticFile | null> => {
    const path = normalize(join(root, relative));
    if (!path.startsWith(`${root}${sep}`)) return null;
    if (!cache.has(path)) {
      let body = await readFile(path).catch(() => null);
      if (body && relative === 'index.html') {
        body = Buffer.from(body.toString('utf8').replace('<head>', `<head>${TELEGRAM_TRANSPORT}`));
      }
      cache.set(
        path,
        body && {
          body,
          gzip: gzipSync(body),
          etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 16)}"`,
          type: TYPES[extname(path)] ?? 'application/octet-stream',
        },
      );
    }
    return cache.get(path) ?? null;
  };

  const send = (
    req: IncomingMessage,
    res: ServerResponse,
    file: StaticFile,
    cacheControl: string,
  ) => {
    if (req.headers['if-none-match'] === file.etag) {
      res.writeHead(304, { ETag: file.etag, 'Cache-Control': cacheControl }).end();
      return;
    }
    const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] ?? '');
    const body = gzip ? file.gzip : file.body;
    res.writeHead(200, {
      'Content-Type': file.type,
      'Content-Length': body.length,
      'Cache-Control': cacheControl,
      ETag: file.etag,
      Vary: 'Accept-Encoding',
      ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
    });
    res.end(body);
  };

  const json = (res: ServerResponse, status: number, data: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost');
    if (pathname === '/api/v1/bootstrap') {
      await new Promise((resolve) => setTimeout(resolve, bootstrapDelayMs));
      return json(res, 200, bootstrap({ access }));
    }
    if (pathname === '/api/v1/hot/products') {
      return json(res, 200, { items: HOT, next_cursor: null });
    }
    if (pathname.startsWith('/api/')) {
      return json(res, 404, { error: { code: 'not_found', message: 'замер: нет мока' } });
    }
    if (pathname.startsWith('/img/')) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': IMMUTABLE });
      res.end(PIXEL);
      return;
    }
    if (pathname.startsWith('/assets/')) {
      const file = await load(pathname);
      if (file) return send(req, res, file, IMMUTABLE);
      res.writeHead(404).end();
      return;
    }
    // Публичные SVG категорий не имеют хеша в имени: перепроверяем, как index.html.
    if (pathname.startsWith('/catalog-icons/')) {
      const file = await load(pathname);
      if (file) return send(req, res, file, 'no-cache');
      res.writeHead(404).end();
      return;
    }
    // History-роутер (§5.1): любой путь приложения — index.html.
    const index = await load('index.html');
    if (!index) throw new Error(`нет ${join(root, 'index.html')}: сначала pnpm build`);
    send(req, res, index, 'no-cache');
  };

  const server = createServer((req, res) => {
    handle(req, res).catch((error: unknown) => {
      console.error(error);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
