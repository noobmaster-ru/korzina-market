import type { Logger } from '../logger.ts';

// Прогрев nginx-кэша imgproxy (PLAN §3 «прогрев после загрузки», §10 images.process, §13.1):
// worker запрашивает подписанные URL пресетов напрямую у imgcache (минуя Caddy и TLS), nginx
// один раз обращается к imgproxy и кладёт ответ в кэш на 365 дней. Первый пользователь получает
// картинку из кэша, а не ждёт кодирования AVIF.
//
// Прогрев — лучшее усилие: ошибка не валит задачу (картинка уже обработана и записана), только
// предупреждение в лог. Тело ответа читается до конца: nginx сохраняет ответ в кэш, когда
// дочитал его от imgproxy, а оборванный клиентом запрос может не попасть в кэш.

/** Параллельность прогрева: как IMGPROXY_WORKERS (§13.1) — больше imgproxy всё равно не возьмёт. */
export const WARMUP_CONCURRENCY = 2;
/** AVIF @3x галереи на двух воркерах imgproxy может ждать очереди — с запасом над 30 с nginx. */
export const WARMUP_TIMEOUT_MS = 45_000;

export interface WarmupResult {
  /** Сколько URL ответили 200. */
  readonly ok: number;
  /** Остальные: путь и статус (0 — нет ответа). */
  readonly failed: readonly { readonly path: string; readonly status: number }[];
  /** `X-Cache-Status` nginx по каждому 200: MISS — положено в кэш, HIT — уже было. */
  readonly cacheStatus: Readonly<Record<string, number>>;
}

export interface WarmupOptions {
  /** `http://imgcache:80`: база без завершающего «/». */
  readonly imgcacheUrl: string;
  /** Относительные URL `/img/…` (`ImgproxySigner.warmupUrls`). */
  readonly paths: readonly string[];
  readonly logger: Logger;
  readonly signal?: AbortSignal;
  readonly concurrency?: number;
  readonly timeoutMs?: number;
}

export async function warmImgcache(options: WarmupOptions): Promise<WarmupResult> {
  const base = options.imgcacheUrl.replace(/\/+$/, '');
  const timeoutMs = options.timeoutMs ?? WARMUP_TIMEOUT_MS;
  const queue = [...options.paths];
  const failed: { path: string; status: number }[] = [];
  const cacheStatus: Record<string, number> = {};
  let ok = 0;

  async function warmOne(path: string): Promise<void> {
    const signals = [AbortSignal.timeout(timeoutMs)];
    if (options.signal) signals.push(options.signal);
    try {
      const response = await fetch(`${base}${path}`, { signal: AbortSignal.any(signals) });
      await response.arrayBuffer();
      if (response.status === 200) {
        ok++;
        const status = response.headers.get('x-cache-status') ?? 'NONE';
        cacheStatus[status] = (cacheStatus[status] ?? 0) + 1;
      } else {
        failed.push({ path, status: response.status });
      }
    } catch {
      failed.push({ path, status: 0 });
    }
  }

  const workers = Array.from(
    { length: Math.min(options.concurrency ?? WARMUP_CONCURRENCY, queue.length) },
    async () => {
      for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
        if (options.signal?.aborted) return;
        await warmOne(path);
      }
    },
  );
  await Promise.all(workers);

  if (failed.length > 0) {
    // Путь содержит только подпись и base64 ключа объекта — секретов в нём нет.
    options.logger.warn(
      { ok, failed: failed.slice(0, 10), total: options.paths.length },
      'images.process: прогрев imgcache прошёл не полностью',
    );
  }
  return { ok, failed, cacheStatus };
}
