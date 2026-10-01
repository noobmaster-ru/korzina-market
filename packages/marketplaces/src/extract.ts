import { MarketplaceError, type ProductLink } from './url.ts';
export const PARSER_VERSION = '1';
export interface SourceProduct extends ProductLink {
  title: string;
  brand?: string;
  category_hint?: string;
  attributes: Record<string, string>;
  extraction_method: 'json-ld' | 'wb-cdn';
  parser_version: string;
  fetched_at: string;
}
function string(value: unknown, max = 300): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text && text.length <= max ? text : undefined;
}
function target(value: unknown, link: ProductLink): boolean {
  if (typeof value !== 'string' && typeof value !== 'number') return false;
  const text = String(value);
  if (text === link.product_id) return true;
  try {
    const url = new URL(text);
    const canonical = new URL(link.canonical_url);
    return (
      url.hostname.replace(/^www\./, '') === canonical.hostname.replace(/^www\./, '') &&
      url.pathname.replace(/\/$/, '') === canonical.pathname.replace(/\/$/, '')
    );
  } catch {
    return false;
  }
}
export function extractProduct(html: string, link: ProductLink): SourceProduct {
  // Не полагаться на слова «робот» в описании настоящего товара.
  if (/__wbaas|<title[^>]*>\s*(?:Antibot Captcha|Вы не робот\?|Доступ ограничен)/i.test(html))
    throw new MarketplaceError('source_unavailable');
  const products: Record<string, unknown>[] = [];
  let nodes = 0;
  function visit(value: unknown, depth = 0) {
    if (depth > 20 || ++nodes > 2000 || !value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const child of value) visit(child, depth + 1);
      return;
    }
    const node = value as Record<string, unknown>;
    if (
      node['@type'] === 'Product' ||
      (Array.isArray(node['@type']) && node['@type'].includes('Product'))
    )
      products.push(node);
    for (const child of Object.values(node)) visit(child, depth + 1);
  }
  for (const match of html.matchAll(
    /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  )) {
    try {
      visit(JSON.parse(match[1] ?? ''));
    } catch {
      /* Остальные JSON-LD могут быть корректны. */
    }
  }
  const matches = products.filter((p) =>
    [p.productID, p.sku, p.url, p['@id'], p.mainEntityOfPage].some((v) => target(v, link)),
  );
  const product = matches[0];
  const title = string(product?.name);
  if (
    !product ||
    !title ||
    matches.some((p) => string(p.name) !== title) ||
    /^(?:Wildberries|Ozon|Яндекс\s*Маркет|Доступ ограничен)$/i.test(title)
  )
    throw new MarketplaceError('title_not_found');
  const attributes: Record<string, string> = {};
  if (Array.isArray(product.additionalProperty))
    for (const raw of product.additionalProperty.slice(0, 30)) {
      if (!raw || typeof raw !== 'object') continue;
      const name = string(raw.name, 80),
        value = string(raw.value, 200);
      if (name && value && !['__proto__', 'constructor', 'prototype'].includes(name))
        attributes[name] = value;
    }
  const brand = string(
    typeof product.brand === 'object' && product.brand
      ? (product.brand as Record<string, unknown>).name
      : product.brand,
    100,
  );
  const category = string(product.category, 200);
  return {
    ...link,
    title,
    ...(brand ? { brand } : {}),
    ...(category ? { category_hint: category } : {}),
    attributes,
    extraction_method: 'json-ld',
    parser_version: PARSER_VERSION,
    fetched_at: new Date().toISOString(),
  };
}
