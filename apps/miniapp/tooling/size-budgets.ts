// Бюджеты PLAN §5.3 для size-limit (.size-limit.ts). Что входит в старт и в маршрут — по графу
// чанков из манифеста Vite (build.manifest в vite.config.ts → dist/.vite/manifest.json).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Запись манифеста Vite — нужные здесь поля. */
export interface ManifestChunk {
  file: string;
  src?: string;
  isEntry?: boolean;
  isDynamicEntry?: boolean;
  imports?: string[];
  dynamicImports?: string[];
  css?: string[];
}

export type Manifest = Record<string, ManifestChunk>;

/** Проверка size-limit с плагином @size-limit/file; пути — от каталога приложения. */
export interface SizeCheck {
  name: string;
  path: string[];
  limit: string;
  gzip?: boolean;
  brotli?: boolean;
}

/** §5.3. Единицы size-limit: kB = 1000 байт, как в отчёте Vite. */
export const BUDGETS = {
  /** HTML-оболочка без сжатия: скелетон главной и критический CSS инлайн. */
  html: '20 kB',
  /** Стартовый JS, gz (решение заказчика 28.09.2026; было 140). */
  start: '150 kB',
  /** JS маршрута, gz: сверх того, что уже загрузил старт. */
  route: '30 kB',
  /**
   * Чанк шторок `@tema/ui/sheets`, gz — свой бюджет (решение заказчика 29.09.2026): Base UI
   * Drawer ≈ 28 КБ, чанк грузится в фоне, когда экран уже показан.
   */
  sheets: '35 kB',
  /** CSS, gz. */
  css: '15 kB',
} as const;

/** Экран, с которого стартует приложение: Telegram открывает `/`, он ведёт на `/home`. */
export const START_ROUTE = 'src/routes/home.tsx';

export const MANIFEST_PATH = '.vite/manifest.json';

/** Чанки по ключам манифеста и всё, что они импортируют статически (рекурсивно). */
export function staticClosure(manifest: Manifest, keys: Iterable<string>): Set<string> {
  const seen = new Set<string>();
  const queue = [...keys];
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    if (seen.has(key)) {
      continue;
    }
    const chunk = manifest[key];
    if (chunk === undefined) {
      throw new Error(`манифест Vite: нет чанка «${key}»`);
    }
    seen.add(key);
    queue.push(...(chunk.imports ?? []));
  }
  return seen;
}

/**
 * Подпись ленивого чанка: у маршрута — его путь (`src/routes/$tab/p/$productId.tsx?tsr-split=…`
 * → «маршрут /$tab/p/$productId»), у пакета — имя модуля («@tema/ui/sheets», «web-vitals»).
 */
export function chunkLabel(key: string): string {
  const [path = key] = key.split('?');
  const route = /^src\/routes\/(.+)\.tsx$/.exec(path);
  if (route?.[1] !== undefined) {
    return `маршрут /${route[1]}`.replace(/\/index$/, '');
  }
  const pkg = /(?:^|\/)packages\/([^/]+)\/src\/(.+?)(?:\/index)?\.tsx?$/.exec(path);
  if (pkg?.[1] !== undefined && pkg[2] !== undefined) {
    return `@tema/${pkg[1]}/${pkg[2]}`;
  }
  // Сторонний пакет (web-vitals для RUM): последний node_modules в пути — имя пакета.
  const dependency = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(path);
  if (dependency?.[1] !== undefined) {
    return dependency[1];
  }
  return path;
}

/** Ленивые чанки со своим бюджетом вместо `route` — по подписи chunkLabel. */
const LAZY_BUDGETS: Readonly<Record<string, string>> = { '@tema/ui/sheets': BUDGETS.sheets };

function isStartRoute(key: string): boolean {
  return key === START_ROUTE || key.startsWith(`${START_ROUTE}?`);
}

/**
 * Проверки size-limit:
 * - HTML-оболочка (без сжатия);
 * - старт: вход `index.html`, чанки маршрута `/home` и всё, что они импортируют статически;
 * - CSS — все стили сборки;
 * - каждый ленивый чанк (маршрут, шторки) — вместе со статическими зависимостями, которых нет
 *   в старте: столько догружает первый переход на экран. У шторок бюджет свой.
 */
export function sizeChecks(manifest: Manifest, dist = 'dist'): SizeCheck[] {
  const keys = Object.keys(manifest).sort();
  const entries = keys.filter((key) => manifest[key]?.isEntry);
  if (entries.length !== 1) {
    throw new Error(`манифест Vite: ожидался один вход, а их ${entries.length}`);
  }
  // Маршрут не вынесен в свой чанк — он уже во входе.
  const start = staticClosure(manifest, [...entries, ...keys.filter(isStartRoute)]);
  const files = (chunks: Iterable<string>) =>
    [...chunks].map((key) => `${dist}/${manifest[key]?.file}`).sort();

  const css = new Set(keys.flatMap((key) => manifest[key]?.css ?? []));
  if (css.size === 0) {
    throw new Error('манифест Vite: в сборке нет CSS');
  }

  const checks: SizeCheck[] = [
    { name: 'HTML-оболочка', path: [`${dist}/index.html`], brotli: false, limit: BUDGETS.html },
    { name: 'старт /home: JS', path: files(start), gzip: true, limit: BUDGETS.start },
    {
      name: 'CSS',
      path: [...css].map((file) => `${dist}/${file}`).sort(),
      gzip: true,
      limit: BUDGETS.css,
    },
  ];
  for (const key of keys) {
    if (!manifest[key]?.isDynamicEntry || start.has(key)) {
      continue;
    }
    const own = [...staticClosure(manifest, [key])].filter((chunk) => !start.has(chunk));
    const name = chunkLabel(key);
    checks.push({ name, path: files(own), gzip: true, limit: LAZY_BUDGETS[name] ?? BUDGETS.route });
  }
  return checks;
}

/**
 * Проверки по готовой сборке в `<appDir>/dist`. Файл, которого нет на диске, size-limit молча
 * пропустил бы (glob без совпадений) и занизил бы размер — поэтому отсутствие любого файла
 * (устаревший манифест, сборки нет) — ошибка.
 */
export function sizeChecksFromDist(appDir: string, dist = 'dist'): SizeCheck[] {
  if (!existsSync(join(appDir, START_ROUTE))) {
    // Иначе чанк стартового экрана посчитался бы как обычный маршрут, а старт — без него.
    throw new Error(`нет ${START_ROUTE}: поправьте START_ROUTE в tooling/size-budgets.ts`);
  }
  const manifestFile = join(appDir, dist, MANIFEST_PATH);
  if (!existsSync(manifestFile)) {
    throw new Error(`нет ${manifestFile}: сначала соберите приложение (pnpm build)`);
  }
  const manifest = JSON.parse(readFileSync(manifestFile, 'utf8')) as Manifest;
  const checks = sizeChecks(manifest, dist);
  for (const check of checks) {
    for (const file of check.path) {
      if (!existsSync(join(appDir, file))) {
        throw new Error(`${check.name}: нет файла ${file} — сборка и манифест разошлись`);
      }
    }
  }
  return checks;
}
