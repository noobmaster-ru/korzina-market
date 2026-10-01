import { extractProduct } from './extract.ts';
import type { ProductLink } from './url.ts';
// 7.1: /card/<slug>/<id>, JSON-LD; sku бывает отличным от id, сопоставляем также Product.url.
export const extractYandexMarket = (html: string, link: ProductLink) => extractProduct(html, link);
