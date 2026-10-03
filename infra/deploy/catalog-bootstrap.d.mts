export type CatalogTable =
  | 'categories'
  | 'tiles'
  | 'suppliers'
  | 'supplier_categories'
  | 'supplier_contacts'
  | 'products'
  | 'product_images';
export interface CatalogSnapshot {
  format: number;
  tables: Record<CatalogTable, Record<string, unknown>[]>;
}
export interface QueryClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export const CATALOG_TABLES: readonly CatalogTable[];
export function exportCatalog(db: QueryClient): Promise<CatalogSnapshot>;
export function prepareCatalogImport(
  source: CatalogSnapshot,
  target: CatalogSnapshot,
): CatalogSnapshot;
export function bootstrapCatalog(
  db: QueryClient,
  source: CatalogSnapshot,
  options?: { apply?: boolean },
): Promise<{
  applied: boolean;
  counts: Record<CatalogTable, number>;
  catalogVersion?: string;
  protectedTablesVerified?: number;
}>;
