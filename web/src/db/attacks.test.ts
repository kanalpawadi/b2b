import { beforeAll, expect, it } from 'vitest';
import { brokenRules, openOffice, type Office } from './shopFixture';

// What someone would try against the live site: a shop's own sign-in, used by hand instead of through the app.

let o: Office;
let pack: string;
let shop: string;
let other: string;
beforeAll(async () => {
  o = await openOffice();
  pack = (await o.product('Cotton vest', ['M'])).pack.M!;
  shop = o.shops[0]!.id;
  other = o.shops[1]!.id;
  await o.order(o.shops[1]!, { [pack]: 2 });
}, 60_000);

const INJECTIONS = [
  `'; drop table public.orders; --`, `' or '1'='1`, `x' union select mrp::text from public.products --`, `$$; delete from public.profiles; $$`,
  `"; update public.profiles set role='admin' --`, `%' or true --`, `\\'; select 1; --`, `{"$ne":null}`, `<script>alert(1)</script>`, `=HYPERLINK("http://x","y")`,
];
const everything = async () => {
  const out: Record<string, unknown> = {};
  for (const t of ['orders', 'order_items', 'products', 'companies', 'trades', 'supply_lines', 'admin_invites']) out[t] = (await o.db.pg.query(`select * from public.${t} order by 1`)).rows;
  out.roles = (await o.db.pg.query('select id, role, status, is_owner from public.profiles order by id')).rows;
  return out;
};

it('treats SQL typed into any box as plain text', async () => {
  const before = await everything();
  for (const bad of INJECTIONS) {
    const page = await o.rpc<{ total: number }>(shop, 'catalogue_page', { p_search: bad });
    expect(page.total, bad).toBe(0);
    for (const args of [{ p_sort: bad }, { p_company_id: bad }, { p_limit: bad }]) await expect(o.rpc(shop, 'catalogue_page', args), bad).rejects.toThrow();
    for (const line of [{ pack_id: bad, packs: 1 }, { pack_id: pack, packs: bad }]) {
      await expect(o.rpc(shop, 'create_order', { p_items: o.json([line]), p_idempotency_key: crypto.randomUUID() }), bad).rejects.toThrow(/invalid line/);
    }
  }
  expect(await everything()).toEqual(before);

  const placed = await o.rpc<{ id: string; note: string }>(shop, 'create_order', { p_items: o.json([{ pack_id: pack, packs: 1 }]), p_idempotency_key: crypto.randomUUID(), p_note: INJECTIONS[0] });
  expect(placed.note).toBe(INJECTIONS[0]);
  await o.db.as(shop, 'update public.profiles set shop_name = $1 where id = $2', [INJECTIONS[0], shop]);
  const [me] = await o.db.as<{ shop_name: string; role: string }>(shop, 'select shop_name, role from public.profiles');
  expect(me).toEqual({ shop_name: INJECTIONS[0], role: 'retailer' });
  expect(await brokenRules(o.db)).toEqual([]);
});

it('refuses silly numbers in an order', async () => {
  for (const packs of [0, -5, 1.5, 99999, '1e9', null]) {
    await expect(o.rpc(shop, 'create_order', { p_items: o.json([{ pack_id: pack, packs }]), p_idempotency_key: crypto.randomUUID() }), String(packs)).rejects.toThrow(/invalid line/);
  }
});

it('gives a shop no way to become an admin or change its own standing', async () => {
  for (const set of [`role = 'admin'`, 'is_owner = true', `phone = '919999999999'`, 'verified_at = now()', `approved_by = id`, `email = 'x@y.z'`]) {
    await expect(o.db.as(shop, `update public.profiles set ${set} where id = '${shop}'`), set).rejects.toThrow(/permission denied/);
  }
  await expect(o.db.as(shop, `update public.profiles set status = 'blocked' where id = '${shop}'`)).rejects.toThrow(/cannot change your own/);
  await expect(o.rpc(shop, 'request_admin_access')).rejects.toThrow(/already a retailer/);
  await expect(o.rpc(shop, 'apply_admin_invite', { p_id: shop })).rejects.toThrow(/permission denied/);
  for (const fn of ['dashboard_stats', 'admin_clear_catalogue_and_orders']) await expect(o.rpc(shop, fn), fn).rejects.toThrow(/admin/i);
  await expect(o.rpc(shop, 'invite_admin', { p_email: 'x@example.test' })).rejects.toThrow(/only admins/i);
  await expect(o.rpc(shop, 'admin_delete_account', { p_id: other })).rejects.toThrow(/only admins/i);
  await expect(o.rpc(shop, 'admin_delete_company', { p_id: other })).rejects.toThrow(/admin/i);
  await expect(o.rpc(shop, 'product_mrp', { p_id: other })).rejects.toThrow(/only admins/i);
  await expect(o.rpc(shop, 'dashboard_breakdown', { p_since: '2020-01-01' })).rejects.toThrow(/admin/i);
});

it('shows a shop nobody else’s details, orders or alerts, and lets it change none of them', async () => {
  expect(await o.db.as(shop, 'select id from public.profiles')).toEqual([{ id: shop }]);
  expect(await o.db.as(shop, 'select id from public.orders where retailer_id = $1', [other])).toEqual([]);
  expect(await o.db.as(shop, 'select id from public.notifications where user_id <> $1', [shop])).toEqual([]);
  expect(await o.db.as(shop, 'select * from public.audit_logs')).toEqual([]);
  const [theirs] = (await o.db.pg.query<{ id: string }>('select id from public.orders where retailer_id = $1', [other])).rows;
  await expect(o.rpc(shop, 'set_order_status', { p_order_id: theirs!.id, p_status: 'cancelled' })).rejects.toThrow(/not found/);
  expect(await o.db.as(shop, `update public.profiles set city = 'X' where id = $1 returning id`, [other])).toEqual([]);
  for (const sql of ['delete from public.orders', `update public.orders set status = 'completed'`, 'insert into public.order_items default values', 'select mrp from public.products', 'truncate public.announcements']) {
    await expect(o.db.as(shop, sql), sql).rejects.toThrow(/permission denied/);
  }
  await expect(o.db.as(shop, `insert into public.announcements (title) values ('Sale')`)).rejects.toThrow(/row-level security/);
  await expect(o.db.as(shop, `insert into public.companies (name, logo_path) values ('Fake', 'x.webp')`)).rejects.toThrow();
});

it('gives signed-out visitors no table and no function', async () => {
  const { rows } = await o.db.pg.query<{ what: string }>(`
    select c.relname::text as what from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
      and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate')
    union all select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')`);
  expect(rows).toEqual([]);
  const truncate = await o.db.pg.query(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and has_table_privilege('authenticated', oid, 'truncate')`);
  expect(truncate.rows).toEqual([]);
});

it('removes hidden characters but keeps Indian languages, emoji and new lines', async () => {
  const tag = [...'ignore'].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');
  await o.db.as(shop, 'update public.profiles set shop_name = $1 where id = $2', [`Sha\u200Bh\u202E Sto${tag}re\u0007`, shop]);
  expect(await o.db.as(shop, 'select shop_name from public.profiles')).toEqual([{ shop_name: 'Shah Store' }]);
  const kept = 'शाह स्टोर्स क्\u200Dष 👕\nline 2 – ₹';
  const placed = await o.rpc<{ note: string; shop_name: string }>(shop, 'create_order', { p_items: o.json([{ pack_id: pack, packs: 1 }]), p_idempotency_key: crypto.randomUUID(), p_note: `${kept}\uFEFF` });
  expect(placed).toMatchObject({ note: kept, shop_name: 'Shah Store' });
});

it('stops one shop flooding the office with orders', async () => {
  const again = () => o.rpc(o.shops[2]!.id, 'create_order', { p_items: o.json([{ pack_id: pack, packs: 1 }]), p_idempotency_key: crypto.randomUUID() });
  for (let i = 0; i < 30; i++) await again();
  await expect(again()).rejects.toThrow(/lot of orders/);
  await o.rpc(shop, 'create_order', { p_items: o.json([{ pack_id: pack, packs: 1 }]), p_idempotency_key: crypto.randomUUID() }); // other shops aren't held up
});
