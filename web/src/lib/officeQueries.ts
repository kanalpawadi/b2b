import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { unwrap } from './queries';
import type { Order } from './types';

// Stock, pending packs and everything about an order that only the office may
// see. The database refuses all of it to a retailer's account; keeping it in
// its own file keeps it out of the retailer's pages as well.

export type StockState = 'not_counted' | 'out' | 'low' | 'ok';

export interface StockRow {
  pack_id: string; size: string; pieces: number; sort_order: number;
  product_id: string; product_name: string; image_path: string | null;
  company_id: string; company_name: string; trade_id: string; trade_name: string;
  /** Can be ordered: the size, its product and its company are all switched on. */
  live: boolean;
  /** Null until the size has been counted. */
  on_shelf: number | null; set_aside: number | null; free: number | null; low_at: number | null;
  state: StockState; pending: number;
}

export interface StockCompany {
  company_id: string; company_name: string; products: number; sizes: number;
  not_counted: number; low: number; out: number; on_shelf: number; set_aside: number; pending: number;
}

export type MoveKind = 'opening' | 'received' | 'removed' | 'corrected' | 'set_aside' | 'released' | 'sent' | 'returned';

export interface StockMove {
  id: number; pack_id: string | null; product_id: string | null; product_name: string; company_name: string; size: string;
  kind: MoveKind; shelf_change: number; aside_change: number; on_shelf: number; set_aside: number;
  reason: string | null; order_id: string | null; order_number: number | null; actor_name: string | null; created_at: string;
}

export interface PendingRow {
  source: 'order' | 'manual' | 'office';
  /** The order line, or the entry added by hand. */
  entry_id: string;
  order_id: string | null; order_number: number | null; retailer_id: string | null; shop_name: string; city: string | null; phone: string | null;
  company_id: string; company_name: string; trade_id: string; trade_name: string; product_id: string; product_name: string; image_path: string | null;
  pack_id: string; size: string; sort_order: number; pieces: number;
  ordered: number; sent: number; set_aside: number; closed: number; pending: number; hold: boolean; note: string | null; created_at: string;
}

export interface MasterRow {
  pack_id: string; company_id: string; company_name: string; trade_id: string; trade_name: string; product_id: string; product_name: string; image_path: string | null;
  size: string; sort_order: number; pieces: number; shops: number; pending: number; pending_pieces: number; waiting_since: string; counted: boolean;
}

export interface OrderSupply { order_id: string; ordered: number; set_aside: number; sent: number; closed: number; pending: number }

export interface SupplyLine {
  id: string; order_id: string; pack_id: string | null; tracked: boolean;
  ordered: number; set_aside: number; sent: number; closed: number; pending: number; hold: boolean; note: string | null;
}

export interface Dispatch { id: string; order_id: string; number: number; sent_at: string; lines: { order_item_id: string; packs: number }[] }
export interface OrderEvent { id: number; summary: string; actor_name: string | null; created_at: string }

export interface PackCount { pack_id: string; packs: number }
export interface ItemCount { item_id: string; packs: number }
export interface TotalChange { source: string; shop_name: string; order_number: number | null; from: number; to: number }
export interface ShopDetails { shop_name: string; name: string; phone: string; city: string }

const CHUNK = 1000;

/** Every row of a list. The API hands out at most 1,000 at a time. */
export async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: unknown }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const next = await unwrap<T[]>(page(rows.length, rows.length + CHUNK - 1));
    rows.push(...next);
    if (next.length < CHUNK) return rows;
  }
}

// Another admin or a shop's order can change these at any moment.
const fresh = { refetchInterval: 60_000, refetchOnWindowFocus: true, staleTime: 5_000 } as const;

export const useStockCompanies = () =>
  useQuery({ queryKey: ['stock', 'companies'], queryFn: () => unwrap<StockCompany[]>(supabase.from('stock_companies').select('*').order('company_name')), ...fresh });

/** Every size of one company, or (null) of all of them. */
export function useStock(companyId: string | null, enabled = true) {
  return useQuery({
    queryKey: ['stock', 'list', companyId ?? 'all'],
    enabled,
    queryFn: () => fetchAll<StockRow>((from, to) => {
      let q = supabase.from('stock_list').select('*').order('company_name').order('product_name').order('product_id').order('sort_order').order('pack_id');
      if (companyId) q = q.eq('company_id', companyId);
      return q.range(from, to);
    }),
    ...fresh,
  });
}

export interface StockGlance { low: number; out: number; pending: number; ready_orders: number; ready_packs: number }
export const useStockGlance = () => useQuery({ queryKey: ['stock', 'glance'], queryFn: () => unwrap<StockGlance>(supabase.rpc('stock_glance')), ...fresh });

/** The latest changes to a product's stock, newest first. */
export function useStockMoves(productId: string | null) {
  return useQuery({
    queryKey: ['stock', 'moves', productId],
    enabled: Boolean(productId),
    queryFn: () => unwrap<StockMove[]>(supabase.from('stock_moves').select('*').eq('product_id', productId!).order('id', { ascending: false }).limit(300)),
  });
}

export const usePending = () =>
  useQuery({
    queryKey: ['pending', 'list'],
    queryFn: () => fetchAll<PendingRow>((from, to) => supabase.from('pending_list').select('*').order('created_at').order('entry_id').range(from, to)),
    ...fresh,
  });

/** Each product's colours. An order doesn't say which colour, so this is every colour the product comes in. */
export async function loadColours(): Promise<Map<string, string[]>> {
  const all = await fetchAll<{ id: string; colours: string[] }>((from, to) => supabase.from('products').select('id, colours').order('id').range(from, to));
  return new Map(all.map((p) => [p.id, p.colours]));
}

export const useMaster = () =>
  useQuery({
    queryKey: ['pending', 'master'],
    queryFn: () => fetchAll<MasterRow>((from, to) => supabase.from('master_list').select('*').order('company_name').order('product_name').order('product_id').order('sort_order').order('pack_id').range(from, to)),
    ...fresh,
  });

/** What is ready, waiting or part sent, for the open orders on the board. */
export const useOpenSupply = (enabled = true) =>
  useQuery({
    queryKey: ['orders', 'supply'],
    enabled,
    queryFn: async () => new Map((await fetchAll<OrderSupply>((from, to) => supabase.from('order_supply').select('*').or('pending.gt.0,set_aside.gt.0').order('order_id').range(from, to))).map((s) => [s.order_id, s])),
    ...fresh,
  });

export interface OrderOffice { supply: Map<string, SupplyLine>; dispatches: Dispatch[]; events: OrderEvent[] }

/** The office side of one order: where each line's packs are, each delivery, and what was changed. */
export function useOrderOffice(orderId: string | undefined) {
  return useQuery({
    queryKey: ['order', orderId, 'office'],
    enabled: Boolean(orderId),
    queryFn: async (): Promise<OrderOffice> => {
      const [supply, dispatches, events] = await Promise.all([
        unwrap<SupplyLine[]>(supabase.from('supply_lines').select('*').eq('order_id', orderId!)),
        unwrap<Dispatch[]>(supabase.from('dispatches').select('id, order_id, number, sent_at, lines:dispatch_lines(order_item_id, packs)').eq('order_id', orderId!).order('number')),
        unwrap<OrderEvent[]>(supabase.from('order_events').select('id, summary, actor_name, created_at').eq('order_id', orderId!).order('id', { ascending: false }).limit(200)),
      ]);
      return { supply: new Map(supply.map((s) => [s.id, s])), dispatches, events };
    },
    ...fresh,
  });
}

/** Where one size's packs are across the open orders, to move them from one to another. */
export interface SamePack { id: string; order_id: string; set_aside: number; pending: number; hold: boolean; order: { order_number: number; shop_name: string | null; retailer_name: string; status: string; created_at: string } }
export function useSamePack(packId: string | null) {
  return useQuery({
    queryKey: ['stock', 'same-pack', packId],
    enabled: Boolean(packId),
    queryFn: async () => {
      const [lines, level] = await Promise.all([
        unwrap<SamePack[]>(supabase.from('supply_lines').select('id, order_id, set_aside, pending, hold, order:orders(order_number, shop_name, retailer_name, status, created_at)').eq('pack_id', packId!).or('set_aside.gt.0,pending.gt.0')),
        unwrap<{ on_shelf: number; set_aside: number } | null>(supabase.from('stock_levels').select('on_shelf, set_aside').eq('pack_id', packId!).maybeSingle()),
      ]);
      return { lines: lines.filter((l) => l.order.status === 'placed').sort((a, b) => a.order.created_at.localeCompare(b.order.created_at)), free: level ? level.on_shelf - level.set_aside : 0 };
    },
  });
}

const TOUCHED = ['stock', 'pending', 'orders', 'order', 'dashboard', 'notifications', 'directory'];

/** Calls a database function, then refreshes every office list: one change can move packs between many orders. */
function useOffice<A, R = unknown>(fn: string, args: (a: A) => Record<string, unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: A) => unwrap<R>(supabase.rpc(fn, args(a))),
    // After a refusal too: it usually means someone else changed something first.
    onSettled: () => Promise.all(TOUCHED.map((k) => qc.invalidateQueries({ queryKey: [k] }))),
  });
}

export const useCountStock = () => useOffice<{ lines: PackCount[]; reason?: string }>('stock_count', (a) => ({ p_lines: a.lines, p_reason: a.reason?.trim() || null }));
export const useChangeStock = () => useOffice<{ lines: PackCount[]; reason?: string }>('stock_change', (a) => ({ p_lines: a.lines, p_reason: a.reason?.trim() || null }));
/** Packs at which a size counts as low; -1 switches its alert off. */
export const useSetLow = () => useOffice<PackCount[]>('stock_set_low', (p_lines) => ({ p_lines }));

export interface SendResult { dispatch_id: string; number: number; packs: number; completed: boolean }
export const useSendReady = () => useOffice<string, SendResult>('admin_send_ready', (p_order_id) => ({ p_order_id }));
export const useCloseRest = () => useOffice<{ id: string; reason: string }>('admin_close_rest', (a) => ({ p_order_id: a.id, p_reason: a.reason.trim() || null }));
export const useReopenOrder = () => useOffice<string>('admin_reopen_order', (p_order_id) => ({ p_order_id }));
export const useCorrectDispatch = () => useOffice<{ id: string; lines: ItemCount[]; reason: string }>('admin_correct_dispatch', (a) => ({ p_dispatch_id: a.id, p_lines: a.lines, p_reason: a.reason.trim() || null }));
export const useSetAside = () => useOffice<{ item: string; packs: number }>('admin_set_aside', (a) => ({ p_item_id: a.item, p_packs: a.packs }));
export const useMoveAside = () => useOffice<{ from: string; to: string; packs: number }>('admin_move_aside', (a) => ({ p_from_item: a.from, p_to_item: a.to, p_packs: a.packs }));

export interface OrderInput { items: (PackCount | ItemCount)[]; note: string; retailerId: string | null; shop: ShopDetails | null }
const orderArgs = (a: OrderInput) => ({ p_items: a.items, p_note: a.note.trim() || null, p_retailer_id: a.retailerId, p_shop: a.shop });
export const useCreateManualOrder = () => useOffice<OrderInput & { key: string }, Order>('admin_create_order', (a) => ({ ...orderArgs(a), p_key: a.key }));
export const useEditOrder = () => useOffice<OrderInput & { id: string }, Order>('admin_edit_order', (a) => ({ ...orderArgs(a), p_id: a.id }));

export const useSetPending = () => useOffice<{ item: string; packs: number; note: string; reason: string }>('admin_set_pending', (a) => ({ p_item_id: a.item, p_packs: a.packs, p_note: a.note.trim() || null, p_reason: a.reason.trim() || null }));
export const useSaveEntry = () =>
  useOffice<{ id: string | null; packId: string; packs: number; retailerId: string | null; shopName: string; note: string }, string>('pending_entry_save', (a) => ({
    p_id: a.id, p_pack_id: a.packId, p_packs: a.packs, p_retailer_id: a.retailerId, p_shop_name: a.shopName.trim() || null, p_note: a.note.trim() || null,
  }));
export const useCloseEntry = () => useOffice<{ id: string; reason: string }>('pending_entry_close', (a) => ({ p_id: a.id, p_reason: a.reason.trim() || null }));
export const useEntriesToOrder = () => useOffice<string[], Order>('pending_entries_to_order', (p_ids) => ({ p_ids }));
export const useSetTotal = () => useOffice<{ packId: string; total: number; expected: number }>('pending_set_total', (a) => ({ p_pack_id: a.packId, p_total: a.total, p_expected: a.expected, p_apply: true }));

/** What changing a Master list total would do to each shop's entry. Saves nothing. */
export function useTotalPreview(packId: string, total: number, expected: number, enabled: boolean) {
  return useQuery({
    queryKey: ['pending', 'preview', packId, total, expected],
    enabled,
    retry: false,
    queryFn: () => unwrap<TotalChange[]>(supabase.rpc('pending_set_total', { p_pack_id: packId, p_total: total, p_expected: expected, p_apply: false })),
  });
}

export const useEditShop = () =>
  useOffice<{ id: string; full_name: string; shop_name: string; phone: string; gst_number: string; area: string; city: string; state: string }>('admin_edit_shop', (a) => ({
    p_id: a.id, p_full_name: a.full_name, p_shop_name: a.shop_name, p_phone: a.phone, p_gst_number: a.gst_number, p_area: a.area, p_city: a.city, p_state: a.state,
  }));
