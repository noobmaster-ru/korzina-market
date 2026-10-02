// Серверный resolver, PLAN §6.5.3. Форматы, не подтверждённые в 7.1, не расширяют allowlist.
export const MARKETPLACES = ['wildberries', 'ozon', 'yandex-market'] as const;
export type Marketplace = (typeof MARKETPLACES)[number];
export type FailureCode =
  | 'invalid_url'
  | 'unsupported_url'
  | 'source_unavailable'
  | 'title_not_found';
export class MarketplaceError extends Error {
  readonly code: FailureCode;
  constructor(code: FailureCode) {
    super(code);
    this.code = code;
  }
}
export const HOSTS: Readonly<Record<string, Marketplace>> = {
  'wildberries.ru': 'wildberries',
  'www.wildberries.ru': 'wildberries',
  'ozon.ru': 'ozon',
  'www.ozon.ru': 'ozon',
  'market.yandex.ru': 'yandex-market',
};
export interface ProductLink {
  marketplace: Marketplace;
  product_id: string;
  canonical_url: string;
  key: string;
}
export function allowedUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new MarketplaceError('invalid_url');
  }
  if (url.href.length > 2048) throw new MarketplaceError('invalid_url');
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !HOSTS[url.hostname]
  ) {
    throw new MarketplaceError('unsupported_url');
  }
  url.hash = '';
  return url;
}
export function inputUrl(text: string): URL {
  if (
    text.length > 2048 ||
    [...text].some((char) => char.charCodeAt(0) < 32 && !['\n', '\r', '\t'].includes(char))
  )
    throw new MarketplaceError('invalid_url');
  // Артикул WB — тот же источник/ключ, что и прямая ссылка (PLAN §6.5.1, дополнение 7.9).
  // Работаем со строкой: длинный ID нельзя округлять через Number.
  const article = text.trim();
  if (/^\d+$/.test(article)) {
    if (article.length > 24 || /^0+$/.test(article)) throw new MarketplaceError('invalid_url');
    return allowedUrl(
      `https://www.wildberries.ru/catalog/${article.replace(/^0+/, '')}/detail.aspx`,
    );
  }
  const matches = text.match(/https?:\/\/[^\s<>"]+/gi);
  if (matches?.length !== 1) throw new MarketplaceError('invalid_url');
  return allowedUrl(matches[0].replace(/[),.!?]+$/, ''));
}
export function productLink(url: URL): ProductLink {
  allowedUrl(url.href);
  const marketplace = HOSTS[url.hostname];
  const id =
    marketplace === 'wildberries'
      ? /^\/catalog\/(\d+)\/detail\.aspx$/.exec(url.pathname)?.[1]
      : marketplace === 'ozon'
        ? /^\/product\/(?:[\p{L}\p{N}_-]*-)?(\d+)\/$/u.exec(url.pathname)?.[1]
        : /^(?:\/product--[^/]+|\/card\/[^/]+)\/(\d+)\/?$/.exec(url.pathname)?.[1];
  if (!marketplace || !id || id.length > 24 || /^0+$/.test(id))
    throw new MarketplaceError('unsupported_url');
  const canonical = new URL(url);
  canonical.hash = '';
  // Подтверждённые tracking-параметры. Неизвестные и варианты остаются частью ключа.
  for (const name of [...canonical.searchParams.keys()]) {
    if (
      /^utm_/i.test(name) ||
      ['targetUrl', 'cpc', 'cc', 'show-uid', 'showUid', 'from-show-uid', 'sponsored'].includes(name)
    )
      canonical.searchParams.delete(name);
  }
  canonical.searchParams.sort();
  canonical.hostname =
    marketplace === 'yandex-market'
      ? 'market.yandex.ru'
      : marketplace === 'ozon'
        ? 'www.ozon.ru'
        : 'www.wildberries.ru';
  if (canonical.href.length > 2048) throw new MarketplaceError('invalid_url');
  return {
    marketplace,
    product_id: id,
    canonical_url: canonical.href,
    key: `${marketplace}:${id}:${canonical.searchParams}`,
  };
}
export function isShortLink(url: URL): boolean {
  return (
    (HOSTS[url.hostname] === 'ozon' && /^\/t\/[A-Za-z0-9_-]+\/?$/.test(url.pathname)) ||
    (url.hostname === 'market.yandex.ru' && /^\/cc\/[A-Za-z0-9_-]+\/?$/.test(url.pathname))
  );
}
