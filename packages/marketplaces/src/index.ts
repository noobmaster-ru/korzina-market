import type { SourceProduct } from './extract.ts';
import { loadPage, type PageLoader } from './http.ts';
import { extractOzon } from './ozon.ts';
import { inputUrl, isShortLink, MarketplaceError, productLink } from './url.ts';
import { resolveWildberries } from './wildberries.ts';
import { extractYandexMarket } from './yandex-market.ts';

export * from './extract.ts';
export * from './http.ts';
export * from './url.ts';
export async function resolveProduct(
  raw: string,
  signal: AbortSignal,
  load: PageLoader = loadPage,
): Promise<SourceProduct> {
  const url = inputUrl(raw);
  // Прямую ссылку валидируем до DNS/HTTP. Короткая раскрывается тем же защищённым клиентом.
  if (!isShortLink(url)) {
    const link = productLink(url);
    if (link.marketplace === 'wildberries') return resolveWildberries(link, signal);
  }
  const page = await load(url, signal);
  let link: ReturnType<typeof productLink>;
  try {
    link = productLink(page.url);
  } catch {
    throw new MarketplaceError('source_unavailable');
  }
  return link.marketplace === 'ozon'
    ? extractOzon(page.body, link)
    : extractYandexMarket(page.body, link);
}
export * from './wildberries.ts';
