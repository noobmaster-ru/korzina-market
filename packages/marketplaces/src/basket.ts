import { loadBasketPage, MAX_BASKET_BODY_BYTES, type PageLoader } from './http.ts';
import { MarketplaceError } from './url.ts';

export const MAX_BASKET_ITEMS = 50;
export type BasketFailureCode =
  | 'invalid_url'
  | 'unsupported_url'
  | 'source_unavailable'
  | 'basket_not_found'
  | 'basket_too_large'
  | 'invalid_basket';
export class BasketError extends Error {
  readonly code: BasketFailureCode;
  constructor(code: BasketFailureCode) {
    super(code);
    this.code = code;
  }
}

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

export interface BasketItem {
  line_id: string;
  product_id: string;
  variant_id: string;
  quantity: number;
}
export interface SourceBasket {
  marketplace: 'wildberries';
  items: BasketItem[];
  fetched_at: string;
}
export function basketEndpoint(link: BasketLink): URL {
  return new URL(
    `https://wbx-api-gateway.wildberries.ru/share-basket/api/v1/basket/${link.share_id}`,
  );
}
export function extractBasket(body: string): SourceBasket {
  if (Buffer.byteLength(body) > MAX_BASKET_BODY_BYTES) throw new BasketError('invalid_basket');
  let raw: unknown;
  try {
    raw = JSON.parse(body);
  } catch {
    throw new BasketError('invalid_basket');
  }
  if (!raw || typeof raw !== 'object' || !('items' in raw) || !Array.isArray(raw.items))
    throw new BasketError('invalid_basket');
  if (raw.items.length > MAX_BASKET_ITEMS) throw new BasketError('basket_too_large');
  const items = raw.items.map((item: unknown, index): BasketItem => {
    if (!item || typeof item !== 'object') throw new BasketError('invalid_basket');
    const value = item as Record<string, unknown>;
    const id = (field: unknown) => {
      // Фактический API возвращает integer; округлённый JSON number не принимать.
      if (typeof field !== 'number' || !Number.isSafeInteger(field) || field <= 0)
        throw new BasketError('invalid_basket');
      return String(field);
    };
    const quantity = value.quantity;
    if (
      typeof quantity !== 'number' ||
      !Number.isSafeInteger(quantity) ||
      quantity < 1 ||
      quantity > 999
    )
      throw new BasketError('invalid_basket');
    return {
      line_id: String(index),
      product_id: id(value.nmId),
      variant_id: id(value.chrtId),
      quantity,
    };
  });
  // Не сохраняем URL/shareId и не додумываем размер/цвет из chrtId.
  return { marketplace: 'wildberries', items, fetched_at: new Date().toISOString() };
}
export async function resolveBasket(
  raw: string,
  signal: AbortSignal,
  load: PageLoader = loadBasketPage,
): Promise<SourceBasket> {
  try {
    const endpoint = basketEndpoint(basketLink(raw));
    const page = await load(endpoint, signal);
    if (page.status !== 200 || page.url.href !== endpoint.href)
      throw new BasketError('source_unavailable');
    return extractBasket(page.body);
  } catch (error) {
    if (error instanceof BasketError) throw error;
    if (error instanceof MarketplaceError)
      throw new BasketError(error.code === 'title_not_found' ? 'basket_not_found' : error.code);
    throw new BasketError('source_unavailable');
  }
}
