// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { forbidInBundle } from './forbid-in-bundle.ts';

type GenerateBundle = (this: unknown, options: unknown, bundle: Record<string, unknown>) => void;

function run(files: Record<string, { type: 'chunk' | 'asset'; code?: string; source?: string }>) {
  const hook = forbidInBundle().generateBundle as GenerateBundle;
  const bundle = Object.fromEntries(
    Object.entries(files).map(([fileName, file]) => [fileName, { fileName, ...file }]),
  );
  const context = {
    error(message: string): never {
      throw new Error(message);
    },
  };
  hook.call(context, {}, bundle);
}

describe('forbidInBundle', () => {
  it('пропускает чистый бандл', () => {
    expect(() =>
      run({ 'assets/index.js': { type: 'chunk', code: 'console.log(1)' } }),
    ).not.toThrow();
  });

  it('роняет сборку, если в чанк попал dev-мок', () => {
    expect(() =>
      run({ 'assets/index.js': { type: 'chunk', code: 'console.warn("[dev-env] VITE_DEV…")' } }),
    ).toThrow(/assets\/index\.js: в прод-бандл попал dev-код/);
    expect(() =>
      run({
        'assets/x.js': {
          type: 'chunk',
          code: 'log("Environment was mocked by the mockTelegramEnv function")',
        },
      }),
    ).toThrow(/dev-код/);
  });

  it('ассеты (HTML, CSS) не проверяет', () => {
    expect(() => run({ 'index.html': { type: 'asset', source: '[dev-env]' } })).not.toThrow();
  });
});
