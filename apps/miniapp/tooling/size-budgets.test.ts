// @vitest-environment node
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BUDGETS,
  chunkLabel,
  MANIFEST_PATH,
  type Manifest,
  START_ROUTE,
  sizeChecks,
  sizeChecksFromDist,
  staticClosure,
} from './size-budgets.ts';

// Граф как у настоящей сборки: вход, ленивая главная, два маршрута с общим чанком и шторки.
const manifest: Manifest = {
  'index.html': {
    file: 'assets/index-a.js',
    isEntry: true,
    imports: ['_react.js'],
    dynamicImports: [
      'src/routes/home.tsx?tsr-split=component',
      'src/routes/$tab/p/$productId.tsx?tsr-split=component',
      'src/routes/profile/index.tsx?tsr-split=component',
      '../../packages/ui/src/sheets/index.ts',
    ],
    css: ['assets/index-a.css'],
  },
  '_react.js': { file: 'assets/react-b.js' },
  '_cx.js': { file: 'assets/cx-c.js', imports: ['_react.js'] },
  '_shared.js': { file: 'assets/shared-d.js', imports: ['_cx.js'] },
  'src/routes/home.tsx?tsr-split=component': {
    file: 'assets/home-e.js',
    isDynamicEntry: true,
    imports: ['_cx.js', 'index.html'],
  },
  'src/routes/$tab/p/$productId.tsx?tsr-split=component': {
    file: 'assets/_productId-f.js',
    isDynamicEntry: true,
    imports: ['_shared.js', '_cx.js'],
  },
  'src/routes/profile/index.tsx?tsr-split=component': {
    file: 'assets/profile-g.js',
    isDynamicEntry: true,
    imports: ['_shared.js'],
  },
  '../../packages/ui/src/sheets/index.ts': {
    file: 'assets/sheets-h.js',
    isDynamicEntry: true,
    imports: ['_react.js'],
  },
};

const byName = (name: string) => sizeChecks(manifest).find((check) => check.name === name);

describe('staticClosure', () => {
  it('идёт по статическим импортам рекурсивно, ленивые не берёт', () => {
    expect([...staticClosure(manifest, ['index.html'])].sort()).toEqual([
      '_react.js',
      'index.html',
    ]);
  });

  it('чанк, которого нет в манифесте, — ошибка', () => {
    expect(() => staticClosure(manifest, ['_nope.js'])).toThrow('_nope.js');
  });
});

describe('chunkLabel', () => {
  it.each([
    ['src/routes/$tab/p/$productId.tsx?tsr-split=component', 'маршрут /$tab/p/$productId'],
    ['src/routes/$tab/c/$categoryId/index.tsx?tsr-split=component', 'маршрут /$tab/c/$categoryId'],
    ['src/routes/profile/index.tsx?tsr-split=component', 'маршрут /profile'],
    ['../../packages/ui/src/sheets/index.ts', '@tema/ui/sheets'],
    [
      '../../node_modules/.pnpm/web-vitals@6.2.2/node_modules/web-vitals/dist/web-vitals.js',
      'web-vitals',
    ],
    ['../../node_modules/.pnpm/@scope+pkg@1.0.0/node_modules/@scope/pkg/index.js', '@scope/pkg'],
    ['_cx.js', '_cx.js'],
  ])('%s → %s', (key, label) => {
    expect(chunkLabel(key)).toBe(label);
  });
});

describe('sizeChecks (§5.3)', () => {
  it('старт — вход, главная и их статические зависимости', () => {
    expect(byName('старт /home: JS')).toEqual({
      name: 'старт /home: JS',
      path: [
        'dist/assets/cx-c.js',
        'dist/assets/home-e.js',
        'dist/assets/index-a.js',
        'dist/assets/react-b.js',
      ],
      gzip: true,
      limit: BUDGETS.start,
    });
  });

  it('маршрут считается без того, что уже загрузил старт', () => {
    expect(byName('маршрут /$tab/p/$productId')?.path).toEqual([
      'dist/assets/_productId-f.js',
      'dist/assets/shared-d.js',
    ]);
    expect(byName('маршрут /profile')?.path).toEqual([
      'dist/assets/profile-g.js',
      'dist/assets/shared-d.js',
    ]);
    expect(byName('маршрут /profile')?.limit).toBe(BUDGETS.route);
  });

  it('у шторок свой бюджет', () => {
    expect(byName('@tema/ui/sheets')).toMatchObject({
      path: ['dist/assets/sheets-h.js'],
      limit: BUDGETS.sheets,
    });
  });

  it('главная не проверяется отдельным маршрутом — она в старте', () => {
    expect(sizeChecks(manifest).map((check) => check.name)).toEqual([
      'HTML-оболочка',
      'старт /home: JS',
      'CSS',
      '@tema/ui/sheets',
      'маршрут /$tab/p/$productId',
      'маршрут /profile',
    ]);
  });

  it('главная во входе (без своего чанка) — старт из одного входа', () => {
    const { 'src/routes/home.tsx?tsr-split=component': _home, ...rest } = manifest;
    const start = sizeChecks(rest).find((check) => check.name === 'старт /home: JS');
    expect(start?.path).toEqual(['dist/assets/index-a.js', 'dist/assets/react-b.js']);
  });

  it('HTML — без сжатия, CSS — все стили сборки', () => {
    expect(byName('HTML-оболочка')).toMatchObject({ path: ['dist/index.html'], brotli: false });
    expect(byName('CSS')).toMatchObject({ path: ['dist/assets/index-a.css'], gzip: true });
  });

  it('входов не один — ошибка', () => {
    expect(() =>
      sizeChecks({ ...manifest, 'other.html': { file: 'assets/o.js', isEntry: true } }),
    ).toThrow('один вход');
  });
});

describe('sizeChecksFromDist', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  function app(files: string[]): string {
    dir = mkdtempSync(join(tmpdir(), 'size-budgets-'));
    for (const file of [START_ROUTE, `dist/${MANIFEST_PATH}`, ...files]) {
      mkdirSync(dirname(join(dir, file)), { recursive: true });
      writeFileSync(
        join(dir, file),
        file.endsWith('manifest.json') ? JSON.stringify(manifest) : '',
      );
    }
    return dir;
  }

  const built = [
    'dist/index.html',
    ...new Set(Object.values(manifest).flatMap((chunk) => [chunk.file, ...(chunk.css ?? [])])),
  ].map((file) => (file.startsWith('dist/') ? file : `dist/${file}`));

  it('все файлы на месте — проверки', () => {
    expect(sizeChecksFromDist(app(built))).toHaveLength(6);
  });

  it('файла из манифеста нет на диске — ошибка, а не заниженный размер', () => {
    const appDir = app(built.filter((file) => !file.endsWith('shared-d.js')));
    expect(() => sizeChecksFromDist(appDir)).toThrow('dist/assets/shared-d.js');
  });

  it('сборки нет — ошибка с подсказкой', () => {
    dir = mkdtempSync(join(tmpdir(), 'size-budgets-'));
    mkdirSync(dirname(join(dir, START_ROUTE)), { recursive: true });
    writeFileSync(join(dir, START_ROUTE), '');
    expect(() => sizeChecksFromDist(dir as string)).toThrow('pnpm build');
  });
});
