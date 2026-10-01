import type { SourceProduct } from './extract.ts';
import { PARSER_VERSION } from './extract.ts';
import { loadResource, type PageLoader } from './http.ts';
import { MarketplaceError, type ProductLink } from './url.ts';

// Подтверждено 7.1: JSON на публичном CDN, не Seller API. Карта корзин — версия адаптера.
const BASKETS = [
  143, 287, 431, 719, 1007, 1061, 1115, 1169, 1313, 1601, 1655, 1919, 2045, 2189, 2405,
];
export function wildberriesResource(link: ProductLink): URL {
  const id = Number(link.product_id),
    vol = Math.floor(id / 100000),
    part = Math.floor(id / 1000);
  const basket = BASKETS.findIndex((max) => vol <= max) + 1;
  if (!Number.isSafeInteger(id) || basket === 0) throw new MarketplaceError('source_unavailable');
  return new URL(
    `https://basket-${String(basket).padStart(2, '0')}.wbbasket.ru/vol${vol}/part${part}/${id}/info/ru/card.json`,
  );
}
export async function resolveWildberries(
  link: ProductLink,
  signal: AbortSignal,
  load: PageLoader = loadResource,
): Promise<SourceProduct> {
  const page = await load(wildberriesResource(link), signal);
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(page.body);
  } catch {
    throw new MarketplaceError('title_not_found');
  }
  if (
    String(raw.nm_id) !== link.product_id ||
    typeof raw.imt_name !== 'string' ||
    !raw.imt_name.trim() ||
    raw.imt_name.length > 300
  )
    throw new MarketplaceError('title_not_found');
  const attributes: Record<string, string> = {};
  if (Array.isArray(raw.options))
    for (const option of raw.options.slice(0, 30)) {
      if (
        option &&
        typeof option.name === 'string' &&
        typeof option.value === 'string' &&
        option.name.length <= 80 &&
        option.value.length <= 200 &&
        !['__proto__', 'constructor', 'prototype'].includes(option.name)
      )
        attributes[option.name] = option.value;
    }
  return {
    ...link,
    title: raw.imt_name.trim(),
    ...(typeof raw.subj_name === 'string' ? { category_hint: raw.subj_name.slice(0, 200) } : {}),
    attributes,
    extraction_method: 'wb-cdn',
    parser_version: PARSER_VERSION,
    fetched_at: new Date().toISOString(),
  };
}
