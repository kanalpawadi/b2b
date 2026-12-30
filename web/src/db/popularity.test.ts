import { beforeEach, describe, expect, it } from 'vitest';
import { openOffice, type Office } from './shopFixture';

let o: Office;
beforeEach(async () => { o = await openOffice(); }, 60_000);

interface Page { total: number; items: Record<string, unknown>[] }
const page = (args: Record<string, unknown> = {}, uid = o.shops[0]!.id) => o.rpc<Page>(uid, 'catalogue_page', args);
const names = async (args?: Record<string, unknown>) => (await page(args)).items.map((i) => i.name);
/** Products made in one test share a timestamp, so give them clear ages. */
const age = (id: string, days: number) => o.db.pg.query(`update public.products set created_at = now() - $2 * interval '1 day' where id = $1`, [id, days]);

describe('most popular first', () => {
  it('counts 3 for each pack sent and 1 for each cart add, across all shops', async () => {
    const [a, b, c] = [await o.product('Apple', ['M']), await o.product('Berry', ['M']), await o.product('Cherry', ['M'])];
    await age(a.id, 1); await age(b.id, 2); await age(c.id, 3);
    expect(await names()).toEqual(['Apple', 'Berry', 'Cherry']); // nothing sold yet: newest first
    const [A, B] = o.shops;
    for (const s of o.shops) await o.rpc(s.id, 'note_cart_add', { p_product_id: b.id }); // 3 points
    expect(await names()).toEqual(['Berry', 'Apple', 'Cherry']);
    const order = await o.order(A!, { [c.pack.M!]: 2 });
    expect(await names()).toEqual(['Berry', 'Apple', 'Cherry']); // ordered, but nothing sent yet
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id }); // 6 points
    expect(await names()).toEqual(['Cherry', 'Berry', 'Apple']);
    // Taking the same product in and out of the cart all day changes nothing.
    for (let i = 0; i < 9; i++) await o.rpc(B!.id, 'note_cart_add', { p_product_id: a.id });
    expect(await names()).toEqual(['Cherry', 'Berry', 'Apple']);
  });

  it('forgets what is older than 90 days', async () => {
    const [a, b] = [await o.product('Apple', ['M']), await o.product('Berry', ['M'])];
    await age(a.id, 1); await age(b.id, 2);
    const order = await o.order(o.shops[0]!, { [b.pack.M!]: 5 });
    await o.rpc(o.admin, 'admin_send_ready', { p_order_id: order.id });
    expect((await names())[0]).toBe('Berry');
    await o.db.pg.query(`update public.dispatches set sent_at = now() - interval '91 days'`);
    expect((await names())[0]).toBe('Apple');
  });

  it('never hands out the scores, the MRP or any stock', async () => {
    const p = await o.product('Apple', ['M']);
    await o.count(p.pack.M!, 1);
    const all = JSON.stringify(await page());
    expect(all).not.toMatch(/mrp|price|:"?249(\.0+)?[",}\]]|score|points|stock|shelf|pending/i);
  });
});

describe('brand, category, search and pages', () => {
  it('finds, sorts and pages', async () => {
    await o.product('Zebra vest', ['M']);
    await o.product('alpha vest', ['M'], { company: 'Company Y' });
    await o.product('Middle brief', ['M'], { category: 'Briefs' });
    const [vests] = await o.db.as<{ id: string }>(o.admin, `select id from public.trades where name = 'Vests'`);
    const [y] = await o.db.as<{ id: string }>(o.admin, `select id from public.companies where name = 'Company Y'`);
    expect(await names({ p_sort: 'az' })).toEqual(['alpha vest', 'Middle brief', 'Zebra vest']);
    expect(await names({ p_sort: 'az', p_trade_id: vests!.id })).toEqual(['alpha vest', 'Zebra vest']);
    expect(await names({ p_company_id: y!.id })).toEqual(['alpha vest']);
    expect(await names({ p_search: '  VEST ', p_sort: 'az' })).toEqual(['alpha vest', 'Zebra vest']);
    expect(await names({ p_search: '100%' })).toEqual([]); // no wildcards
    const second = await page({ p_sort: 'az', p_offset: 2, p_limit: 2 });
    expect([second.total, second.items.map((i) => i.name)]).toEqual([3, ['Zebra vest']]);
    await expect(page({ p_sort: 'price' })).rejects.toThrow(/sort/);
  });

  it('leaves out hidden products and switched-off sizes, for admins too', async () => {
    const p = await o.product('Apple', ['M', 'L']);
    await o.product('Apple', ['M'], { id: p.id });
    const [item] = (await page()).items as { packs: { label: string }[] }[];
    expect(item!.packs.map((k) => k.label)).toEqual(['M']);
    await o.db.as(o.admin, 'update public.products set is_active = false where id = $1', [p.id]);
    expect((await page()).total).toBe(0);
    expect((await page({}, o.admin)).total).toBe(0);
  });

  it('is only for accounts that are active', async () => {
    await o.db.pg.query(`update public.profiles set status = 'blocked' where id = $1`, [o.shops[0]!.id]);
    await expect(page()).rejects.toThrow(/not active/i);
  });
});

describe('the last steps admins couldn’t edit', () => {
  it('edits an update after posting it, but nothing else about it', async () => {
    const [a] = await o.db.as<{ id: string }>(o.admin, `insert into public.announcements (kind, title, body) values ('announcement', 'Diwali ofer', 'x') returning id`);
    await o.db.as(o.admin, `update public.announcements set title = 'Diwali offer' where id = $1`, [a!.id]);
    expect((await o.db.as<{ title: string }>(o.shops[0]!.id, 'select title from public.announcements where id = $1', [a!.id]))[0]!.title).toBe('Diwali offer');
    await expect(o.db.as(o.admin, `update public.announcements set kind = 'new_product' where id = $1`, [a!.id])).rejects.toThrow(/permission denied/);
    expect(await o.db.as(o.shops[0]!.id, `update public.announcements set title = 'Hacked' where id = $1 returning id`, [a!.id]).catch(() => [])).toEqual([]);
  });

  it('corrects a shop’s details and checks them', async () => {
    const shop = o.shops[0]!.id;
    const args = { p_id: shop, p_full_name: 'Owner', p_shop_name: 'Better Shop', p_phone: '98765 43210', p_gst_number: '', p_area: 'Main Road', p_city: 'Pune', p_state: 'Maharashtra' };
    await o.rpc(o.admin, 'admin_edit_shop', args);
    const [p] = (await o.db.pg.query('select shop_name, phone, gst_number, role, status from public.profiles where id = $1', [shop])).rows;
    expect(p).toEqual({ shop_name: 'Better Shop', phone: '919876543210', gst_number: null, role: 'retailer', status: 'active' });
    await expect(o.rpc(o.admin, 'admin_edit_shop', { ...args, p_phone: '12345' })).rejects.toThrow(/10-digit/);
    await expect(o.rpc(o.admin, 'admin_edit_shop', { ...args, p_id: o.admin })).rejects.toThrow(/not found/i);
  });

  it('takes only drawings the app knows', async () => {
    await o.product('Apple', ['M']);
    await o.db.as(o.admin, `update public.trades set artwork = 'vest'`);
    await expect(o.db.as(o.admin, `update public.trades set artwork = 'dragon'`)).rejects.toThrow(/trades_artwork_known/);
  });
});
