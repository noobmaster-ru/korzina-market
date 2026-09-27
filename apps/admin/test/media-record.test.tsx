import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type MediaRecord, useMediaRecord } from '../src/api/use-media-record.ts';

// Ожидание обработки картинки: useOne Refine подменён — запись задаёт тест.

interface Row {
  id: string;
  image: string | null;
  updated_at: string;
  [key: string]: unknown;
}

const state = vi.hoisted(() => ({ record: undefined as Row | undefined }));

vi.mock('@refinedev/core', () => ({
  useOne: () => ({
    result: state.record,
    query: { isLoading: false, refetch: () => Promise.resolve() },
  }),
}));

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

let root: Root | undefined;
let latest: MediaRecord<Row> | undefined;

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  latest = undefined;
});

function Probe() {
  latest = useMediaRecord<Row>({
    resource: 'suppliers',
    id: 's1',
    imageOf: (row) => row.image,
    revisionOf: (row) => row.updated_at,
  });
  return null;
}

function mount() {
  root = createRoot(document.createElement('div'));
  act(() => root?.render(<Probe />));
}

function rerender() {
  act(() => root?.render(<Probe />));
}

describe('useMediaRecord: конец обработки картинки', () => {
  it('новая картинка — ожидание кончается', () => {
    state.record = { id: 's1', image: '/img/a.webp', updated_at: '2026-09-27T10:00:00.000Z' };
    mount();
    act(() => latest?.awaitChange());
    expect(latest?.processing).toBe(true);

    state.record = { id: 's1', image: '/img/b.webp', updated_at: '2026-09-27T10:00:05.000Z' };
    rerender();
    expect(latest?.processing).toBe(false);
    expect(latest?.timedOut).toBe(false);
  });

  it('тот же файл ещё раз (URL не меняется) — ожидание кончается по updated_at', () => {
    state.record = { id: 's1', image: '/img/a.webp', updated_at: '2026-09-27T10:00:00.000Z' };
    mount();
    act(() => latest?.awaitChange());
    rerender();
    expect(latest?.processing).toBe(true);

    state.record = { id: 's1', image: '/img/a.webp', updated_at: '2026-09-27T10:00:07.000Z' };
    rerender();
    expect(latest?.processing).toBe(false);
  });
});
