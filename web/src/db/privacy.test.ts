import { beforeAll, expect, it } from 'vitest';
import { openOffice, type Office } from './shopFixture';

let o: Office;
let pack: string;
let asPlaced: unknown;
const seenByShop = async () => ({
  orders: await o.db.as(o.shops[0]!.id, 'select * from public.orders'),
  lines: await o.db.as(o.shops[0]!.id, 'select * from public.order_items'),
  packs: await o.db.as(o.shops[0]!.id, 'select * from public.product_packs'),
  alerts: await o.db.as(o.shops[0]!.id, 'select * from public.notifications'),
});
const outsider = '99999999-9999-4999-8999-999999999999';

beforeAll(async () => {
  o = await openOffice();
  pack = (await o.product('Cotton vest', ['M'])).pack.M!;
  await o.count(pack, 2);
  const order = await o.order(o.shops[0]!, { [pack]: 5 });
  asPlaced = await seenByShop();
  await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
  await o.rpc(o.admin, 'pending_entry_save', { p_id: null, p_pack_id: pack, p_packs: 3, p_retailer_id: o.shops[0]!.id });
}, 60_000);

const TABLES = ['stock_levels', 'stock_moves', 'supply_lines', 'dispatches', 'dispatch_lines', 'pending_entries', 'order_events'];
const VIEWS = ['stock_list', 'stock_companies', 'pending_list', 'master_list', 'order_supply'];

it('shows a shop none of the stock, delivery or pending facts, even about its own order', async () => {
  for (const t of [...TABLES, ...VIEWS]) {
    expect(await o.db.as(o.shops[0]!.id, `select * from public.${t}`), t).toEqual([]);
    expect(await o.db.as(outsider, `select * from public.${t}`), t).toEqual([]);
    expect((await o.db.as(o.admin, `select * from public.${t}`)).length, t).toBeGreaterThan(0);
  }
  await expect(o.db.as(o.admin, 'select * from public.cart_adds')).rejects.toThrow(/permission denied/);
});

it('lets nobody write those tables directly, admins included', async () => {
  for (const uid of [o.shops[0]!.id, o.admin]) {
    for (const t of [...TABLES, 'cart_adds']) {
      await expect(o.db.as(uid, `delete from public.${t}`), t).rejects.toThrow(/permission denied/);
      await expect(o.db.as(uid, `insert into public.${t} default values`), t).rejects.toThrow(/permission denied/);
    }
    await expect(o.db.as(uid, `update public.stock_levels set on_shelf = 999`)).rejects.toThrow(/permission denied/);
    await expect(o.db.as(uid, `update public.product_packs set is_active = false`)).rejects.toThrow(/permission denied/);
  }
});

it('changes nothing a shop can see when part of its order is sent', async () => {
  expect(await seenByShop()).toEqual(asPlaced);
  expect(asPlaced).toMatchObject({ orders: [{ status: 'placed', completed_at: null }] });
  const words = (await o.alerts(o.shops[0]!.id)).map((n) => n.title + n.body).join(' ');
  expect(words).not.toMatch(/stock|pending|short|deliver|dispatch|sent/i);
});

it('refuses every office action to a shop, and to someone not signed in', async () => {
  const calls: [string, Record<string, unknown>][] = [
    ['stock_count', { p_lines: '[]' }], ['stock_change', { p_lines: '[]' }], ['stock_set_low', { p_lines: '[]' }], ['stock_glance', {}],
    ['admin_send_ready', { p_order_id: pack }], ['admin_close_rest', { p_order_id: pack }], ['admin_correct_dispatch', { p_dispatch_id: pack, p_lines: '[]' }],
    ['admin_set_aside', { p_item_id: pack, p_packs: 1 }], ['admin_move_aside', { p_from_item: pack, p_to_item: pack, p_packs: 1 }],
    ['admin_reopen_order', { p_order_id: pack }], ['admin_delete_order', { p_id: pack }],
    ['admin_create_order', { p_items: '[]', p_key: pack }], ['admin_edit_order', { p_id: pack, p_items: '[]' }],
    ['admin_set_pending', { p_item_id: pack, p_packs: 1 }], ['pending_entry_save', { p_id: null, p_pack_id: pack, p_packs: 1 }],
    ['pending_entry_close', { p_id: pack }], ['pending_entries_to_order', { p_ids: [pack] }], ['pending_set_total', { p_pack_id: pack, p_total: 1, p_expected: 1 }],
    ['admin_edit_shop', { p_id: pack, p_full_name: 'x', p_shop_name: 'x', p_phone: 'x', p_gst_number: null, p_area: null, p_city: 'x', p_state: 'x' }],
  ];
  for (const [fn, args] of calls) {
    await expect(o.rpc(o.shops[0]!.id, fn, args), fn).rejects.toThrow(/only admins/i);
    await expect(o.rpc(outsider, fn, args), fn).rejects.toThrow(/only admins/i);
  }
});

it('keeps the database’s own helpers out of every browser’s reach', async () => {
  const { rows } = await o.db.pg.query<{ f: string }>(`
    select p.oid::regprocedure::text f from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like '\\_%'
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))`);
  expect(rows).toEqual([]);
  // Signed-out visitors can call none of the new functions either.
  const anon = await o.db.pg.query<{ f: string }>(`select p.proname f from pg_proc p where p.pronamespace = 'public'::regnamespace
    and has_function_privilege('anon', p.oid, 'execute') and p.proname ~ '^(stock_|pending_|admin_|catalogue_|note_cart|create_order|set_order|save_product)'`);
  expect(anon.rows.map((r) => r.f)).toEqual([]);
});

it('fixes the search path of every function that runs with full rights', async () => {
  const { rows } = await o.db.pg.query<{ f: string }>(`select p.proname f from pg_proc p where p.pronamespace = 'public'::regnamespace
    and p.prosecdef and not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)`);
  expect(rows).toEqual([]);
});
