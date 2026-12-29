import { supabase } from '../../../lib/supabase';
import { sortSizes } from '../../../lib/sizes';
import type { OrderItem, OrderWithItems, Profile } from '../../../lib/types';

// What an order bill says, whichever file it ends up in. The PDF and the
// Excel sheet both draw from this. Bills are for the office only, and list
// packs and quantities: the app handles no prices at all.

export const BILL_COLOURS = {
  ink: '#1a1f2b', soft: '#4a4f5c', mute: '#6f6959', line: '#e6dfd1', grid: '#d9d1c1', paper: '#f7f3ec',
  indigo: '#1e2a4a', navy: '#2e3a8c', magenta: '#c2297b', marigold: '#e09a2c', leaf: '#3d7a55', madder: '#b4432e',
};

export interface History {
  position: number;
  total: number;
  completed: number;
  packs: number;
}

/** One bill row: a design, with the pieces ordered in each of its sizes. */
export interface BillRow {
  key: string;
  company: string;
  name: string;
  trade: string | null;
  sizes: string[];
  qty: Record<string, number>;
  packs: number;
  pieces: number;
}

export interface BillData {
  order: OrderWithItems;
  rows: BillRow[];
  buyer: Pick<Profile, 'full_name' | 'shop_name' | 'phone' | 'email' | 'gst_number' | 'area' | 'city' | 'state'> | null;
  history: History | null;
}

export type ProductInfo = { id: string; sizes: string[]; trade: { name: string } | null };

/** Groups the order's lines (one per size pack) into one row per design. */
export function billRows(items: OrderItem[], products: Map<string, ProductInfo>): BillRow[] {
  const rows = new Map<string, BillRow>();
  for (const it of items) {
    const key = it.product_id ?? `${it.company_name}|${it.product_name}`;
    const info = it.product_id ? products.get(it.product_id) : undefined;
    let row = rows.get(key);
    if (!row) {
      row = { key, company: it.company_name, name: it.product_name, trade: info?.trade?.name ?? null, sizes: [...(info?.sizes ?? [])], qty: {}, packs: 0, pieces: 0 };
      rows.set(key, row);
    }
    row.packs += it.packs;
    row.pieces += it.line_pieces;
    for (const line of it.composition) {
      row.qty[line.size] = (row.qty[line.size] ?? 0) + line.qty * it.packs;
      if (!row.sizes.includes(line.size)) row.sizes.push(line.size);  // product since changed or removed
    }
  }
  // Sizes nobody ordered at the end of a list don't need a column.
  for (const row of rows.values()) {
    let last = row.sizes.length - 1;
    while (last >= 0 && !row.qty[row.sizes[last]!]) last--;
    row.sizes = row.sizes.slice(0, last + 1);
  }
  return [...rows.values()];
}

/** Every size ordered anywhere on the bill, smallest first. */
export function orderedSizes(rows: BillRow[]): string[] {
  return sortSizes([...new Set(rows.flatMap((r) => r.sizes.filter((s) => r.qty[s])))]);
}

export function billTotals(rows: BillRow[]) {
  return {
    packs: rows.reduce((s, r) => s + r.packs, 0),
    pieces: rows.reduce((s, r) => s + r.pieces, 0),
  };
}

export const STATUS_LABEL = { placed: 'Open', completed: 'Completed', cancelled: 'Cancelled' } as const;

export const partyName = ({ order: o, buyer }: BillData) => buyer?.shop_name ?? o.shop_name ?? o.retailer_name;
export const partyAddress = ({ order: o, buyer }: BillData) => (buyer ? [buyer.area, buyer.city, buyer.state].filter(Boolean).join(', ') : o.city) || null;

export const billFileName = (orderNumber: number, ext: 'pdf' | 'xlsx') => `MSC-Bill-${orderNumber}.${ext}`;

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
};

export async function loadBill(orderId: string): Promise<BillData> {
  const { data: order, error } = await supabase.from('orders').select('*, items:order_items(*)').eq('id', orderId).single();
  if (error || !order) throw error ?? new Error('Order not found');
  const o = order as OrderWithItems;

  const ids = [...new Set(o.items.map((i) => i.product_id).filter((x): x is string => Boolean(x)))];
  const { data: prods } = ids.length
    ? await supabase.from('products').select('id, sizes, trade:trades(name)').in('id', ids)
    : { data: [] };
  const products = new Map(((prods ?? []) as unknown as ProductInfo[]).map((p) => [p.id, p]));
  const rows = billRows(o.items, products);
  if (!o.retailer_id) return { order: o, rows, buyer: null, history: null };

  const [{ data: buyer }, { data: past }, { data: dir }] = await Promise.all([
    supabase.from('profiles').select('full_name, shop_name, phone, email, gst_number, area, city, state').eq('id', o.retailer_id).maybeSingle(),
    supabase.from('orders').select('id, status, created_at').eq('retailer_id', o.retailer_id),
    supabase.from('user_directory').select('packs_ordered').eq('id', o.retailer_id).maybeSingle(),
  ]);
  const history = (past ?? []) as { id: string; status: string; created_at: string }[];
  return {
    order: o,
    rows,
    buyer: buyer as BillData['buyer'],
    history: {
      position: history.filter((r) => r.created_at <= o.created_at).length,
      total: history.length,
      completed: history.filter((r) => r.status === 'completed').length,
      packs: Number((dir as { packs_ordered?: number } | null)?.packs_ordered ?? 0),
    },
  };
}
