import { supabase } from '../../../lib/supabase';
import { fileSafe } from '../../documents/save';
import { sortSizes } from '../../../lib/sizes';
import { num } from '../../../lib/format';
import type { OrderItem, OrderWithItems, Profile } from '../../../lib/types';
import type { Dispatch, PendingRow } from '../../../lib/officeQueries';
import type { Tone } from '../../documents/paper';

// What a bill says, whichever file it ends up in: the PDF and the Excel sheet
// both draw from this. Three kinds share one design: everything on an order,
// what one delivery took, and what a shop is still waiting for. Bills are for
// the office only, and list packs and pieces: the app handles no prices.

export interface History {
  /** Which of the shop's orders this is; 0 when the bill isn't about one order. */
  position: number;
  total: number;
  completed: number;
  packs: number;
}

/** One bill row: a design, with the pieces in each of its sizes. */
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

export interface BillDoc {
  /** ORDER BILL, DISPATCH BILL or PENDING BILL. */
  kicker: string;
  title: string;
  at: string;
  status: { label: string; tone: Tone } | null;
  notes: { label: string; text: string; bad?: boolean }[];
  /** Printed faintly across every page. */
  stamp: string | null;
  footer: string;
  /** Without the extension. */
  fileName: string;
}

export interface Party { name: string; person: string | null; address: string | null; phone: string | null; gst: string | null }

export interface BillData { doc: BillDoc; party: Party; rows: BillRow[]; history: History | null }

export type ProductInfo = { id: string; sizes: string[]; trade: { name: string } | null };
type BillLine = Pick<OrderItem, 'product_id' | 'product_name' | 'company_name' | 'composition' | 'packs' | 'pieces_per_pack'>;

/** Groups lines (one per size pack) into one row per design. */
export function billRows(items: BillLine[], products: Map<string, ProductInfo>): BillRow[] {
  const rows = new Map<string, BillRow>();
  for (const it of items) {
    if (!it.packs) continue;
    const key = it.product_id ?? `${it.company_name}|${it.product_name}`;
    const info = it.product_id ? products.get(it.product_id) : undefined;
    let row = rows.get(key);
    if (!row) {
      row = { key, company: it.company_name, name: it.product_name, trade: info?.trade?.name ?? null, sizes: [...(info?.sizes ?? [])], qty: {}, packs: 0, pieces: 0 };
      rows.set(key, row);
    }
    row.packs += it.packs;
    row.pieces += it.packs * it.pieces_per_pack;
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

const STATUS = {
  placed: { label: 'Open', tone: 'open' }, completed: { label: 'Completed', tone: 'done' }, cancelled: { label: 'Cancelled', tone: 'stopped' },
} as const;

export const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
};


/** The bill for a whole order. */
export function orderDoc(o: OrderWithItems): BillDoc {
  return {
    kicker: 'ORDER BILL', title: `#${o.order_number}`, at: o.created_at, status: STATUS[o.status], footer: `Order #${o.order_number}`, fileName: `MSC-Bill-${o.order_number}`,
    stamp: o.status === 'cancelled' ? 'CANCELLED' : null,
    notes: [
      ...(o.note ? [{ label: 'Note from the shop', text: o.note }] : []),
      ...(o.cancel_reason ? [{ label: 'Cancelled', text: o.cancel_reason, bad: true }] : []),
    ],
  };
}

/** The bill for one delivery of an order, and the lines it took. */
export function dispatchDoc(o: OrderWithItems, d: Pick<Dispatch, 'number' | 'sent_at' | 'lines'>): { doc: BillDoc; items: OrderItem[] } {
  const sent = new Map(d.lines.map((l) => [l.order_item_id, l.packs]));
  const no = `#${o.order_number}-${d.number}`;
  return {
    doc: {
      kicker: 'DISPATCH BILL', title: no, at: d.sent_at, status: { label: `Delivery ${d.number}`, tone: 'done' }, notes: o.note ? [{ label: 'Note from the shop', text: o.note }] : [],
      stamp: null, footer: `Dispatch ${no}`, fileName: `MSC-Dispatch-${o.order_number}-${d.number}`,
    },
    items: o.items.map((i) => ({ ...i, packs: sent.get(i.id) ?? 0 })).filter((i) => i.packs > 0),
  };
}

/** The bill for everything a shop is waiting for. Every row must be the same shop's. */
export function pendingDoc(rows: PendingRow[], now = new Date()): { doc: BillDoc; items: BillLine[] } {
  const shop = rows[0]!.shop_name;
  const orders = [...new Set(rows.map((r) => r.order_number).filter((n) => n !== null))].sort((a, b) => a - b);
  const packs = rows.reduce((s, r) => s + r.pending, 0);
  return {
    doc: {
      kicker: 'PENDING BILL', title: `${num(packs)} pack${packs === 1 ? '' : 's'}`, at: now.toISOString(), status: { label: 'Waiting for stock', tone: 'open' },
      notes: orders.length ? [{ label: orders.length === 1 ? 'From order' : 'From orders', text: orders.map((n) => `#${n}`).join(', ') }] : [],
      stamp: null, footer: `Pending for ${shop}`, fileName: `MSC-Pending-${fileSafe(shop)}`,
    },
    items: rows.map((r) => ({
      product_id: r.product_id, product_name: r.product_name, company_name: r.company_name, composition: [{ size: r.size, qty: r.pieces }], packs: r.pending, pieces_per_pack: r.pieces,
    })),
  };
}

type Buyer = Pick<Profile, 'full_name' | 'shop_name' | 'phone' | 'gst_number' | 'area' | 'city' | 'state'>;

async function finish(doc: BillDoc, items: BillLine[], retailerId: string | null, fallback: Party, upTo?: string): Promise<BillData> {
  const ids = [...new Set(items.map((i) => i.product_id).filter((x): x is string => Boolean(x)))];
  const products = ids.length ? supabase.from('products').select('id, sizes, trade:trades(name)').in('id', ids) : null;
  const [prods, buyer, past, dir] = await Promise.all([
    products,
    retailerId ? supabase.from('profiles').select('full_name, shop_name, phone, gst_number, area, city, state').eq('id', retailerId).maybeSingle() : null,
    retailerId ? supabase.from('orders').select('id, status, created_at').eq('retailer_id', retailerId) : null,
    retailerId ? supabase.from('user_directory').select('packs_ordered').eq('id', retailerId).maybeSingle() : null,
  ]);
  const failed = prods?.error ?? buyer?.error ?? past?.error ?? dir?.error;
  if (failed) throw failed;

  const b = buyer?.data as Buyer | null | undefined;
  const orders = (past?.data ?? []) as { status: string; created_at: string }[];
  return {
    doc,
    rows: billRows(items, new Map(((prods?.data ?? []) as unknown as ProductInfo[]).map((p) => [p.id, p]))),
    party: b ? { name: b.shop_name ?? fallback.name, person: b.full_name, address: [b.area, b.city, b.state].filter(Boolean).join(', ') || null, phone: b.phone ?? fallback.phone, gst: b.gst_number } : fallback,
    history: b ? {
      position: upTo ? orders.filter((r) => r.created_at <= upTo).length : 0,
      total: orders.length,
      completed: orders.filter((r) => r.status === 'completed').length,
      packs: Number((dir?.data as { packs_ordered?: number } | null)?.packs_ordered ?? 0),
    } : null,
  };
}

/** The bill for an order, or (with `dispatchId`) for one of its deliveries. */
export async function loadBill(orderId: string, dispatchId?: string): Promise<BillData> {
  const { data: order, error } = await supabase.from('orders').select('*, items:order_items(*)').eq('id', orderId).single();
  if (error || !order) throw error ?? new Error('Order not found');
  const o = order as OrderWithItems;
  const party = { name: o.shop_name ?? o.retailer_name, person: o.retailer_name, address: o.city, phone: o.retailer_phone, gst: null };
  if (!dispatchId) return finish(orderDoc(o), o.items, o.retailer_id, party, o.created_at);

  const { data: d, error: e } = await supabase.from('dispatches').select('number, sent_at, lines:dispatch_lines(order_item_id, packs)').eq('id', dispatchId).single();
  if (e || !d) throw e ?? new Error('Delivery not found');
  const { doc, items } = dispatchDoc(o, d as Pick<Dispatch, 'number' | 'sent_at' | 'lines'>);
  return finish(doc, items, o.retailer_id, party, o.created_at);
}

export async function loadPendingBill(rows: PendingRow[]): Promise<BillData> {
  if (!rows.length) throw new Error('Nothing is pending for this shop.');
  const { doc, items } = pendingDoc(rows);
  const r = rows[0]!;
  return finish(doc, items, r.retailer_id, { name: r.shop_name, person: null, address: r.city, phone: r.phone, gst: null });
}
