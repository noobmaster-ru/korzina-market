import { MarketplaceError } from './url.ts';

export interface BasketLink {
  marketplace: 'wildberries';
  share_id: string;
  canonical_url: string;
}

// Только подтверждённый формат общей корзины (PLAN §6.5.10). Не одиночный ProductLink.
export function basketLink(raw: string): BasketLink {
  if (
    raw.length > 2048 ||
    [...raw.trim()].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    throw new MarketplaceError('invalid_url');
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new MarketplaceError('invalid_url');
  }
  if (
    url.protocol !== 'https:' ||
    !['wildberries.ru', 'www.wildberries.ru'].includes(url.hostname) ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== '/basket'
  )
    throw new MarketplaceError('unsupported_url');
  const ids = url.searchParams.getAll('shareId');
  const id = ids[0];
  if (
    ids.length !== 1 ||
    !id ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(id) ||
    [...url.searchParams.keys()].some((key) => key !== 'shareId')
  )
    throw new MarketplaceError('invalid_url');
  return {
    marketplace: 'wildberries',
    share_id: id,
    canonical_url: `https://www.wildberries.ru/basket?${new URLSearchParams({ shareId: id })}`,
  };
}
