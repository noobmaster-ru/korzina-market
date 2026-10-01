import { extractProduct } from './extract.ts';
import type { ProductLink } from './url.ts';
// 7.1: JSON-LD только на целевой карточке; CDN/API и HTML-fallback не подтверждены.
export const extractOzon = (html: string, link: ProductLink) => extractProduct(html, link);
