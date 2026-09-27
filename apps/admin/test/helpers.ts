import { vi } from 'vitest';

/** Ответ JSON, как у admin API. */
export function json(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function apiError(status: number, code: string, fields?: Record<string, string>): Response {
  return json(status, {
    error: { code, message: `server: ${code}`, ...(fields ? { fields } : {}) },
  });
}

export interface RecordedRequest {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  headers: Headers;
  credentials: RequestCredentials | undefined;
}

/**
 * Фейковый fetch: записывает запросы, отвечает функцией `respond`. Путь и query разобраны,
 * тело — из JSON.
 */
export function fakeFetch(respond: (request: RecordedRequest) => Response | Promise<Response>) {
  const requests: RecordedRequest[] = [];
  const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'https://admin.example.test');
    const request: RecordedRequest = {
      method: init?.method ?? 'GET',
      path: url.pathname,
      query: Object.fromEntries(url.searchParams),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      headers: new Headers(init?.headers),
      credentials: init?.credentials,
    };
    requests.push(request);
    return respond(request);
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, requests };
}

export const ids = {
  a: '0192f2a4-0000-7000-8000-00000000000a',
  b: '0192f2a4-0000-7000-8000-00000000000b',
  c: '0192f2a4-0000-7000-8000-00000000000c',
  d: '0192f2a4-0000-7000-8000-00000000000d',
} as const;
