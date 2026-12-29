import type { PendingRow, StockRow, StockState } from './officeQueries';

// Sorting, filtering and wording for the stock and pending lists. No screen
// code here, so it can be tested by itself.

export const STATE_LABEL: Record<StockState, string> = { not_counted: 'Not counted', out: 'Out of stock', low: 'Low', ok: 'In stock' };
export const MOVE_LABEL = {
  opening: 'Opening stock', received: 'Received', removed: 'Removed', corrected: 'Count corrected',
  set_aside: 'Set aside', released: 'Released', sent: 'Sent', returned: 'Returned',
} as const;

export type StockFilter = 'all' | 'low' | 'out' | 'not_counted' | 'pending';

export const matchesFilter = (r: StockRow, f: StockFilter) => f === 'all' || (f === 'pending' ? r.pending > 0 : r.state === f);

const words = (s: string) => s.toLowerCase().split(/\s+/).filter(Boolean);
/** True when every word typed appears somewhere in the text. */
export const matches = (search: string, ...text: (string | null | undefined)[]) => {
  const hay = text.filter(Boolean).join(' ').toLowerCase();
  return words(search).every((w) => hay.includes(w));
};

export interface StockProduct {
  id: string; name: string; image: string | null; companyId: string; company: string; trade: string; live: boolean;
  sizes: StockRow[]; onShelf: number; setAside: number; free: number; pending: number; notCounted: number;
  /** The most urgent of its sizes. */
  state: StockState;
}

const URGENCY: StockState[] = ['out', 'low', 'not_counted', 'ok'];

/** One entry per product. Rows must already be sorted by product and size. */
export function byProduct(rows: StockRow[]): StockProduct[] {
  const m = new Map<string, StockProduct>();
  for (const r of rows) {
    let p = m.get(r.product_id);
    if (!p) m.set(r.product_id, p = { id: r.product_id, name: r.product_name, image: r.image_path, companyId: r.company_id, company: r.company_name, trade: r.trade_name, live: false, sizes: [], onShelf: 0, setAside: 0, free: 0, pending: 0, notCounted: 0, state: 'ok' });
    p.sizes.push(r);
    p.live ||= r.live;
    p.onShelf += r.on_shelf ?? 0;
    p.setAside += r.set_aside ?? 0;
    p.free += r.free ?? 0;
    p.pending += r.pending;
    if (r.state === 'not_counted') p.notCounted++;
    if (URGENCY.indexOf(r.state) < URGENCY.indexOf(p.state)) p.state = r.state;
  }
  return [...m.values()];
}

export type EntryMode = 'count' | 'add' | 'remove';

/**
 * Turns what was typed beside each size into the lines to save. Boxes left
 * empty are skipped, and so is a count that matches what is already there.
 */
export function stockLines(sizes: StockRow[], typed: Record<string, string>, mode: EntryMode): { lines: { pack_id: string; packs: number }[]; error: string | null; needsReason: boolean } {
  const lines: { pack_id: string; packs: number }[] = [];
  let needsReason = false;
  for (const s of sizes) {
    const t = (typed[s.pack_id] ?? '').trim();
    if (!t) continue;
    if (!/^\d{1,5}$/.test(t)) return { lines: [], error: `Size ${s.size}: enter a whole number up to 99,999`, needsReason: false };
    const n = Number(t);
    if (mode === 'count') {
      if (s.on_shelf === n) continue;
      if (s.on_shelf !== null) needsReason = true;
      lines.push({ pack_id: s.pack_id, packs: n });
    } else if (n > 0) {
      if (s.on_shelf === null) return { lines: [], error: `Count size ${s.size} first, then add or remove packs`, needsReason: false };
      if (mode === 'remove' && n > s.on_shelf) return { lines: [], error: `Size ${s.size} has only ${s.on_shelf} on the shelf`, needsReason: false };
      lines.push({ pack_id: s.pack_id, packs: mode === 'remove' ? -n : n });
    }
  }
  return { lines, error: null, needsReason: needsReason || mode === 'remove' };
}

export interface PendingFilters { search: string; companyId: string; tradeId: string; shop: string }

/** The shop a row belongs to: its account, or the typed name for a shop without one. */
export const shopKey = (r: Pick<PendingRow, 'source' | 'retailer_id' | 'shop_name'>) => r.source === 'office' ? 'office' : r.retailer_id ?? `name:${r.shop_name.trim().toLowerCase()}`;

export const filterPending = <T extends Partial<PendingRow> & Pick<PendingRow, 'company_id' | 'trade_id' | 'product_name' | 'company_name' | 'size'>>(rows: T[], f: PendingFilters) =>
  rows.filter((r) => (!f.companyId || r.company_id === f.companyId) && (!f.tradeId || r.trade_id === f.tradeId)
    && (!f.shop || (r.source !== undefined && shopKey(r as unknown as PendingRow) === f.shop))
    && matches(f.search, r.product_name, r.company_name, r.size, r.shop_name, r.order_number ? `#${r.order_number}` : null));

/** Distinct { value, label } pairs for a filter menu, by label. */
export function options<T>(rows: T[], value: (r: T) => string, label: (r: T) => string) {
  return [...new Map(rows.map((r) => [value(r), label(r)]))].map(([v, l]) => ({ value: v, label: l })).sort((a, b) => a.label.localeCompare(b.label));
}

export const packs = (n: number) => `${n.toLocaleString('en-IN')} pack${n === 1 ? '' : 's'}`;
