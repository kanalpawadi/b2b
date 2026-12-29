import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { brokenRules, openOffice, type Office } from './shopFixture';

let o: Office;
let A: Office['shops'][number];
let B: Office['shops'][number];
let C: Office['shops'][number];
let serial = 0;
const size = async (sizes = ['M']) => (await o.product(`Vest ${++serial}`, sizes)).pack;

beforeAll(async () => {
  o = await openOffice();
  [A, B, C] = o.shops as [typeof A, typeof B, typeof C];
}, 60_000);
afterEach(async () => expect(await brokenRules(o.db)).toEqual([]));

describe('the example in the plan', () => {
  it('goes the way the table says, line by line', async () => {
    const { M } = await size();
    await o.count(M!, 6);
    const order = await o.order(A, { [M!]: 10 });
    const state = async () => {
      const [l, s] = [await o.line(order.id), (await o.level(M!))!];
      return [s.onShelf, l.set_aside, s.free, l.pending, l.sent, await o.status(order.id)];
    };
    expect(await state()).toEqual([6, 6, 0, 4, 0, 'placed']);
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    expect(await state()).toEqual([0, 0, 0, 4, 6, 'placed']);
    await o.change(M!, 15);
    expect(await state()).toEqual([15, 4, 11, 0, 6, 'placed']);
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    expect(await state()).toEqual([11, 0, 11, 0, 10, 'completed']);

    // Two deliveries, so two dispatch bills; and the shop only ever heard "placed" and "completed".
    const sends = await o.db.as<{ number: number; packs: number }>(o.admin, 'select d.number, l.packs from public.dispatches d join public.dispatch_lines l on l.dispatch_id = d.id where d.order_id = $1 order by 1', [order.id]);
    expect(sends).toEqual([{ number: 1, packs: 6 }, { number: 2, packs: 4 }]);
    const heard = (await o.alerts(A.id)).filter((n) => n.title.includes(`#${order.order_number}`));
    expect(heard.map((n) => n.kind)).toEqual(['order_placed', 'order_completed']);
    expect(heard[1]!.body).toBe('Your order has been completed.');
  });
});

describe('counting stock', () => {
  it('leaves sizes that were never counted alone', async () => {
    const { M } = await size();
    const order = await o.order(A, { [M!]: 5 });
    expect(await o.line(order.id)).toMatchObject({ tracked: false, set_aside: 5, pending: 0 });
    // Counting now doesn't take packs for the order that was already there.
    await o.count(M!, 8, null);
    expect(await o.level(M!)).toEqual({ onShelf: 8, setAside: 0, free: 8 });
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    expect(await o.status(order.id)).toBe('completed');
    expect((await o.level(M!))!.onShelf).toBe(8);
  });

  it('gives new stock to the oldest order first', async () => {
    const { M } = await size();
    await o.count(M!, 0);
    const [first, second] = [await o.order(A, { [M!]: 4 }), await o.order(B, { [M!]: 4 })];
    await o.change(M!, 5);
    expect((await o.line(first.id)).set_aside).toBe(4);
    expect((await o.line(second.id)).set_aside).toBe(1);
  });

  it('takes from the newest order first when a recount finds fewer', async () => {
    const { M } = await size();
    await o.count(M!, 8);
    const [first, second] = [await o.order(A, { [M!]: 4 }), await o.order(B, { [M!]: 4 })];
    await o.count(M!, 5, 'Two were torn');
    expect((await o.line(first.id)).set_aside).toBe(4);
    expect(await o.line(second.id)).toMatchObject({ set_aside: 1, pending: 3 });
  });

  it('asks for a reason, and never goes below zero', async () => {
    const { M } = await size();
    await o.count(M!, 3, null);
    await expect(o.count(M!, 2, null)).rejects.toThrow(/say why/i);
    await expect(o.change(M!, -1)).rejects.toThrow(/say why/i);
    await expect(o.change(M!, -4, 'Lost')).rejects.toThrow(/only 3 packs/i);
    await expect(o.count(M!, -1)).rejects.toThrow(/between 0/i);
    const fresh = await size();
    await expect(o.change(fresh.M!, 5)).rejects.toThrow(/opening stock/i);
    expect((await o.level(M!))!.onShelf).toBe(3);
  });

  it('warns admins once when free packs drop to the level they set', async () => {
    const { M } = await size();
    await o.count(M!, 10);
    await o.rpc(o.admin, 'stock_set_low', { p_lines: o.json([{ pack_id: M, packs: 3 }]) });
    const low = async () => (await o.alerts(o.admin)).filter((n) => n.kind === 'low_stock').length;
    const before = await low();
    await o.order(A, { [M!]: 6 });
    expect(await low()).toBe(before);
    await o.order(A, { [M!]: 1 });
    await o.order(A, { [M!]: 1 });
    expect(await low()).toBe(before + 1);
    expect((await o.alerts(A.id)).some((n) => n.kind === 'low_stock')).toBe(false);
  });
});

describe('products', () => {
  it('keeps the stock of a size that is removed and added back', async () => {
    const name = `Vest ${++serial}`;
    const p = await o.product(name, ['M', 'L']);
    await o.count(p.pack.L!, 7);
    await o.product(name, ['M'], { id: p.id });
    expect((await o.db.as(A.id, 'select id from public.product_packs where product_id = $1', [p.id])).length).toBe(1);
    const again = await o.product(name, ['M', 'L'], { id: p.id });
    expect(again.pack.L).toBe(p.pack.L);
    expect((await o.level(p.pack.L!))!.onShelf).toBe(7);
  });

  it('won’t change the pack size while there is stock, but will once it is gone', async () => {
    const name = `Vest ${++serial}`;
    const p = await o.product(name, ['M']);
    await o.count(p.pack.M!, 2);
    await expect(o.product(name, ['M'], { id: p.id, packOf: 12 })).rejects.toThrow(/pack of/i);
    await o.count(p.pack.M!, 0, 'Sold out');
    await o.product(name, ['M'], { id: p.id, packOf: 12 });
  });

  it('can’t be deleted while a shop is waiting, and closes its count when it can', async () => {
    const p = await o.product(`Vest ${++serial}`, ['M']);
    await o.count(p.pack.M!, 1);
    const order = await o.order(A, { [p.pack.M!]: 3 });
    const del = () => o.db.as(o.admin, 'delete from public.products where id = $1', [p.id]);
    await expect(del()).rejects.toThrow(/hide it instead/i);
    await o.rpc(A.id, 'set_order_status', { p_order_id: order.id, p_status: 'cancelled' });
    await del();
    const [m] = (await o.db.pg.query<{ n: number }>('select sum(shelf_change)::int n from public.stock_moves where product_id = $1', [p.id])).rows;
    expect(m!.n).toBe(0);
  });
});

describe('sending, closing and correcting', () => {
  it('closes the rest: sends what is ready and completes', async () => {
    const { M } = await size();
    await o.count(M!, 6);
    const order = await o.order(A, { [M!]: 10 });
    await o.rpc(o.admin, 'admin_close_rest', { p_order_id: order.id, p_reason: 'Discontinued' });
    expect(await o.line(order.id)).toMatchObject({ sent: 6, closed: 4, pending: 0 });
    expect(await o.status(order.id)).toBe('completed');
  });

  it('won’t send nothing, or complete an order nothing was sent on', async () => {
    const { M } = await size();
    await o.count(M!, 0);
    const order = await o.order(A, { [M!]: 2 });
    await expect(o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id })).rejects.toThrow(/nothing is ready/i);
    await expect(o.rpc(o.admin, 'admin_close_rest', { p_order_id: order.id })).rejects.toThrow(/cancel it instead/i);
  });

  it('lets a shop cancel until something is sent, then says only to call', async () => {
    const { M } = await size();
    await o.count(M!, 2);
    const order = await o.order(A, { [M!]: 5 });
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    await expect(o.rpc(A.id, 'set_order_status', { p_order_id: order.id, p_status: 'cancelled' })).rejects.toThrow('Please call the office to cancel this order.');
  });

  it('gives a cancelled or deleted order’s packs to the next one waiting', async () => {
    const { M } = await size();
    await o.count(M!, 4);
    const [first, second, third] = [await o.order(A, { [M!]: 4 }), await o.order(B, { [M!]: 4 }), await o.order(C, { [M!]: 4 })];
    await o.rpc(A.id, 'set_order_status', { p_order_id: first.id, p_status: 'cancelled' });
    expect((await o.line(second.id)).set_aside).toBe(4);
    await o.rpc(o.admin, 'admin_delete_order', { p_id: second.id });
    expect((await o.line(third.id)).set_aside).toBe(4);
    const [log] = (await o.db.pg.query(`select 1 from public.audit_logs where entity = 'orders' and action = 'delete' and entity_id = $1`, [second.id])).rows;
    expect(log).toBeDefined();
  });

  it('puts packs back when a delivery is corrected down, and takes them when it is corrected up', async () => {
    const { M } = await size();
    await o.count(M!, 10);
    const order = await o.order(A, { [M!]: 8 });
    const sent = await o.rpc<{ dispatch_id: string }>(o.admin, 'admin_send_ready', { p_order_id: order.id });
    const item = (await o.line(order.id)).id;
    const fix = (packs: number, reason: string | null = 'Miscounted') => o.rpc(o.admin, 'admin_correct_dispatch', { p_dispatch_id: sent.dispatch_id, p_lines: o.json([{ item_id: item, packs }]), p_reason: reason });
    await expect(fix(5, null)).rejects.toThrow(/say why/i);
    await fix(5);
    expect(await o.level(M!)).toEqual({ onShelf: 5, setAside: 0, free: 5 });
    expect(await o.line(order.id)).toMatchObject({ sent: 5, closed: 3 });
    await expect(fix(9)).rejects.toThrow(/ordered on this line/i);
    await fix(8);
    expect((await o.level(M!))!.onShelf).toBe(2);
    await o.count(M!, 0, 'Sold at the counter');
    await fix(7);
    await o.change(M!, -1, 'Torn');
    await expect(fix(8)).rejects.toThrow(/only 0 packs/i);
  });

  it('moves ready packs between orders, and doesn’t hand taken-back packs straight back', async () => {
    const { M } = await size();
    await o.count(M!, 5);
    const [first, second] = [await o.order(A, { [M!]: 5 }), await o.order(B, { [M!]: 5 })];
    const [a, b] = [(await o.line(first.id)).id, (await o.line(second.id)).id];
    await o.rpc(o.admin, 'admin_move_aside', { p_from_item: a, p_to_item: b, p_packs: 2 });
    expect([(await o.line(first.id)).set_aside, (await o.line(second.id)).set_aside]).toEqual([3, 2]);
    await o.rpc(o.admin, 'admin_set_aside', { p_item_id: a, p_packs: 0 });
    expect([(await o.line(first.id)).set_aside, (await o.line(second.id)).set_aside]).toEqual([0, 5]);
    await o.change(M!, 5);
    expect((await o.line(first.id)).set_aside).toBe(0); // still held back
    await o.rpc(o.admin, 'admin_set_aside', { p_item_id: a, p_packs: 5 });
    expect(await o.line(first.id)).toMatchObject({ set_aside: 5, hold: false });
  });
});

describe('editing orders', () => {
  const edit = (id: string, items: object[], extra: Record<string, unknown> = {}) => o.rpc<{ status: string; total_pieces: number }>(o.admin, 'admin_edit_order', { p_id: id, p_items: o.json(items), p_retailer_id: A.id, ...extra });

  it('changes, adds and removes lines, and stock follows', async () => {
    const p = await size(['M', 'L', 'XL']);
    for (const s of ['M', 'L', 'XL']) await o.count(p[s]!, 10);
    const order = await o.order(A, { [p.M!]: 6, [p.L!]: 4 });
    const m = await o.line(order.id, p.M!);
    const after = await edit(order.id, [{ item_id: m.id, packs: 12 }, { pack_id: p.XL, packs: 3 }]);
    expect(after.total_pieces).toBe(15 * 6);
    expect(await o.line(order.id, p.M!)).toMatchObject({ ordered: 12, set_aside: 10, pending: 2 });
    expect(await o.line(order.id, p.L!)).toBeUndefined();
    expect((await o.level(p.L!))!.setAside).toBe(0);
    expect((await o.alerts(A.id)).at(-1)).toMatchObject({ kind: 'order_updated', body: 'Your order was updated.' });
    const [e] = await o.db.as<{ summary: string }>(o.admin, 'select summary from public.order_events where order_id = $1 order by id desc limit 1', [order.id]);
    expect(e!.summary).toMatch(/size M: 6 → 12 packs/);
  });

  it('won’t go below what was sent', async () => {
    const { M, L } = await size(['M', 'L']);
    await o.count(M!, 5);
    const order = await o.order(A, { [M!]: 8, [L!]: 1 });
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    const [m, l] = [await o.line(order.id, M!), await o.line(order.id, L!)];
    await expect(edit(order.id, [{ item_id: m.id, packs: 4 }, { item_id: l.id, packs: 1 }])).rejects.toThrow(/5 packs already sent/);
    await expect(edit(order.id, [{ item_id: l.id, packs: 1 }])).rejects.toThrow(/already sent/);
    // Down to exactly what was sent leaves nothing to do, so the order completes.
    expect((await edit(order.id, [{ item_id: m.id, packs: 5 }, { item_id: l.id, packs: 1 }])).status).toBe('completed');
  });

  it('opens a completed order again when packs are added, and only then', async () => {
    const { M } = await size();
    await o.count(M!, 5);
    const order = await o.order(A, { [M!]: 5 });
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    const item = (await o.line(order.id)).id;
    expect((await edit(order.id, [{ item_id: item, packs: 5 }], { p_note: 'Left at the shop' })).status).toBe('completed');
    expect((await edit(order.id, [{ item_id: item, packs: 7 }])).status).toBe('placed');
    expect(await o.line(order.id)).toMatchObject({ sent: 5, pending: 2 });
  });

  it('reopens a cancelled order and asks for its packs again', async () => {
    const { M } = await size();
    await o.count(M!, 3);
    const order = await o.order(A, { [M!]: 5 });
    await o.rpc(o.admin, 'set_order_status', { p_order_id: order.id, p_status: 'cancelled' });
    await o.rpc(o.admin, 'admin_reopen_order', { p_order_id: order.id });
    expect(await o.line(order.id)).toMatchObject({ set_aside: 3, pending: 2, closed: 0 });
  });

  it('moves an order to another shop and takes it off the first one', async () => {
    const { M } = await size();
    const order = await o.order(A, { [M!]: 1 });
    await edit(order.id, [{ item_id: (await o.line(order.id)).id, packs: 1 }], { p_retailer_id: B.id });
    expect(await o.db.as(A.id, 'select id from public.orders where id = $1', [order.id])).toEqual([]);
    expect((await o.db.as(B.id, 'select id from public.orders where id = $1', [order.id])).length).toBe(1);
    expect((await o.alerts(A.id)).some((n) => n.title.includes(`#${order.order_number}`))).toBe(false);
  });

  it('enters orders for shops with and without an account, once per tap', async () => {
    const { M } = await size();
    await o.count(M!, 2);
    const args = { p_items: o.json([{ pack_id: M, packs: 3 }]), p_key: '11111111-1111-4111-8111-111111111111', p_shop: o.json({ shop_name: 'Walk-in Stores', phone: '98000 11111', city: 'Nashik' }) };
    const first = await o.rpc<{ id: string; shop_name: string; retailer_phone: string }>(o.admin, 'admin_create_order', args);
    const again = await o.rpc<{ id: string }>(o.admin, 'admin_create_order', args);
    expect(again.id).toBe(first.id);
    expect(first).toMatchObject({ shop_name: 'Walk-in Stores', retailer_phone: '919800011111' });
    expect(await o.line(first.id)).toMatchObject({ set_aside: 2, pending: 1 });
    await o.rpc(o.admin, 'admin_create_order', { ...args, p_key: '22222222-2222-4222-8222-222222222222', p_shop: null, p_retailer_id: B.id });
    expect((await o.alerts(B.id)).at(-1)!.body).toMatch(/entered an order of 18 pieces for you/);
    await expect(o.rpc(o.admin, 'admin_create_order', { ...args, p_key: '33333333-3333-4333-8333-333333333333', p_shop: o.json({}) })).rejects.toThrow(/shop name/i);
  });
});

describe('the pending and master lists', () => {
  const pending = (pack: string) => o.db.as<{ entry_id: string; source: string; shop_name: string; pending: number }>(o.admin, 'select * from public.pending_list where pack_id = $1 order by created_at', [pack]);
  const master = async (pack: string) => (await o.db.as<{ shops: number; pending: number; pending_pieces: number }>(o.admin, 'select * from public.master_list where pack_id = $1', [pack]))[0];

  it('shows the table in the plan, and adds up', async () => {
    const { M, L } = await size(['M', 'L']);
    await o.count(M!, 6);
    await o.count(L!, 0);
    const a = await o.order(A, { [M!]: 10 });
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: a.id });
    await o.order(B, { [M!]: 5, [L!]: 3 });
    expect((await pending(M!)).map((r) => [r.shop_name, r.pending])).toEqual([['Shop A', 4], ['Shop B', 5]]);
    expect(await master(M!)).toMatchObject({ shops: 2, pending: 9, pending_pieces: 54 });
    expect(await master(L!)).toMatchObject({ shops: 1, pending: 3, pending_pieces: 18 });
  });

  it('counts entries typed by hand, gives them no stock, and turns them into an order', async () => {
    const { M } = await size();
    await o.count(M!, 5);
    const save = (args: object) => o.rpc<string>(o.admin, 'pending_entry_save', { p_id: null, p_pack_id: M, p_packs: 4, ...args });
    const id = await save({ p_shop_name: 'Phone Shop', p_note: 'Called on Monday' });
    expect((await o.level(M!))!.setAside).toBe(0);
    expect(await master(M!)).toMatchObject({ shops: 1, pending: 4 });
    const order = await o.rpc<{ id: string; note: string | null }>(o.admin, 'pending_entries_to_order', { p_ids: [id] });
    // A shop can read its order's note, so the office's note goes on the line instead.
    expect(order.note).toBeNull();
    expect((await o.line(order.id)).note).toBe('Called on Monday');
    expect((await o.line(order.id)).set_aside).toBe(4);
    expect(await master(M!)).toBeUndefined();
    const office = await save({});
    await expect(o.rpc(o.admin, 'pending_entries_to_order', { p_ids: [office] })).rejects.toThrow(/choose a shop/i);
    await o.rpc(o.admin, 'pending_entry_close', { p_id: office, p_reason: 'Not needed' });
    expect(await master(M!)).toBeUndefined();
  });

  it('shows whose entries a lower total would change, newest first, before saving it', async () => {
    const { M } = await size();
    await o.count(M!, 0);
    const [a, b] = [await o.order(A, { [M!]: 4 }), await o.order(B, { [M!]: 5 })];
    const set = (p_total: number, p_expected: number, p_apply: boolean) => o.rpc<{ shop_name: string; from: number; to: number }[]>(o.admin, 'pending_set_total', { p_pack_id: M, p_total, p_expected, p_apply });
    const preview = await set(3, 9, false);
    expect(preview.map((c) => [c.shop_name, c.from, c.to])).toEqual([['Shop B', 5, 0], ['Shop A', 4, 3]]);
    expect((await master(M!))!.pending).toBe(9);
    expect(await set(3, 9, true)).toEqual(preview);
    expect([(await o.line(a.id)).pending, (await o.line(b.id)).pending]).toEqual([3, 0]);
    await expect(set(1, 9, true)).rejects.toThrow(/changed to 3/);
    await set(10, 3, true);
    expect((await pending(M!)).find((r) => r.source === 'office')).toMatchObject({ shop_name: 'Office', pending: 7 });
    expect(await master(M!)).toMatchObject({ shops: 1, pending: 10 });
  });

  it('closes pending packs with a reason and can bring them back', async () => {
    const { M } = await size();
    await o.count(M!, 2);
    const order = await o.order(A, { [M!]: 6 });
    const item = (await o.line(order.id)).id;
    const set = (p_packs: number) => o.rpc(o.admin, 'admin_set_pending', { p_item_id: item, p_packs, p_note: 'Mill is late', p_reason: 'Shop agreed' });
    await set(1);
    expect(await o.line(order.id)).toMatchObject({ pending: 1, closed: 3 });
    await expect(set(5)).rejects.toThrow(/0 to 4/);
    await set(4);
    expect(await o.line(order.id)).toMatchObject({ pending: 4, closed: 0 });
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    await set(0); // the last packs wanted: nothing is left, so the order is done
    expect(await o.status(order.id)).toBe('completed');
  });
});
