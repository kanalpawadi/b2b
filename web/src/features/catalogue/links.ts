import type { Announcement } from '../../lib/types';

export interface CatalogueLink { brand?: string | null; category?: string | null; product?: string | null; q?: string }

/** The address of the catalogue with these filters on, or this design open. */
export function catalogueLink(f: CatalogueLink = {}): string {
  const p = new URLSearchParams();
  for (const k of ['brand', 'category', 'q', 'product'] as const) if (f[k]) p.set(k, f[k]!);
  const s = p.toString();
  return `/catalogue${s ? `?${s}` : ''}`;
}

export function announcementLink(a: Pick<Announcement, 'company_id' | 'trade_id' | 'product_id'>): string | null {
  if (!a.company_id) return null;
  return catalogueLink({ brand: a.company_id, category: a.trade_id, product: a.product_id });
}
