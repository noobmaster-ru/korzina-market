import { expect, it, vi } from 'vitest';

// Порядок старта main.tsx (§5.2, §5.3): шаг 1 → bootstrap и первый рендер → шаги 2–7.
// Монтирование SDK здесь не завершается никогда (клиент не ответил на запросы viewport и
// safe area) — рендер и bootstrap всё равно должны уйти.
const log = vi.hoisted(() => [] as string[]);

vi.mock('react-dom/client', () => ({
  createRoot: () => ({ render: () => log.push('render') }),
}));

vi.mock('../src/platform/dev-env.ts', () => ({
  installDevTelegramEnv: () => log.push('dev-env'),
}));

vi.mock('../src/platform/index.ts', () => ({
  getRawInitData: () => 'user=%7B%22id%22%3A1%7D&hash=abc',
  launchPlatform: () => {
    log.push('launch');
    return { inTelegram: true, rawInitData: 'user=%7B%22id%22%3A1%7D&hash=abc' };
  },
  mountPlatform: () => {
    log.push('mount');
    return new Promise<void>(() => {});
  },
  markDevicePerformance: () => undefined,
}));

it('рендер и bootstrap не ждут монтирования SDK', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: string) => {
      log.push(`fetch ${input}`);
      return new Promise<Response>(() => {});
    }),
  );
  document.body.innerHTML = '<div id="root"></div>';

  await import('../src/main.tsx');

  await vi.waitFor(() => {
    expect(log).toContain('render');
    expect(log).toContain('mount');
    expect(log).toContain('fetch /api/v1/bootstrap');
  });
  // Шаг 1 — до всего остального (init() кэширует launch params до роутера); рендер —
  // до шагов 2–7, а не после их завершения.
  expect(log.slice(0, 2)).toEqual(['dev-env', 'launch']);
  expect(log.indexOf('render')).toBeLessThan(log.indexOf('mount'));
});
