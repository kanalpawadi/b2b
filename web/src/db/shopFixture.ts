import { createDb, type Db } from './testDb';

export interface Shop { id: string; name: string }

/** An office, some shops and a few products, set up the way the app does it. */
export async function openOffice(shopNames = ['Shop A', 'Shop B', 'Shop C']) {
  const db = await createDb();
  const admin = await db.addUser({ full_name: 'Office Admin' }, 'office@example.test');
  await db.pg.query(`update public.profiles set role = 'admin', status = 'active', is_owner = true where id = $1`, [admin]);
  const shops: Shop[] = [];
  for (const [i, name] of shopNames.entries()) {
    const id = await db.addUser({ full_name: `${name} Owner` }, `shop${i}@example.test`);
    await db.pg.query(`update public.profiles set shop_name = $2, status = 'active', phone = $3, city = 'Pune', state = 'Maharashtra' where id = $1`,
      [id, name, `91980000000${i}`]);
    shops.push({ id, name });
  }
  await db.as(admin, `insert into public.companies (name, logo_path) values ('Company X', 'x.webp'), ('Company Y', 'y.webp')`);

  const product = async (name: string, sizes: string[], opts: { company?: string; category?: string; packOf?: number; id?: string } = {}) => {
    const [row] = await db.as<{ id: string }>(admin,
      `select id from public.save_product($1, (select id from public.companies where name = $2), null, $3, $4::text[], $5, 249, null,
         array['White'], $4::text[], array['https://example.test/p.jpg'], $6, true)`,
      [opts.id ?? null, opts.company ?? 'Company X', opts.category ?? 'Vests', sizes, name, opts.packOf ?? 6]);
    const packs = await db.as<{ id: string; label: string }>(admin, 'select id, label from public.product_packs where product_id = $1', [row!.id]);
    return { id: row!.id, pack: Object.fromEntries(packs.map((p) => [p.label, p.id])) as Record<string, string> };
  };

  const rpc = async <T = unknown>(uid: string, fn: string, args: Record<string, unknown> = {}): Promise<T> => {
    const keys = Object.keys(args);
    const list = keys.map((k, i) => `${k} => $${i + 1}`).join(', ');
    const [row] = await db.as<{ r: T }>(uid, `select to_jsonb(x) as r from public.${fn}(${list}) x`,
      keys.map((k) => (args[k] !== null && typeof args[k] === 'object' && !Array.isArray(args[k]) ? JSON.stringify(args[k]) : args[k])));
    return row?.r as T;
  };
  const json = (v: unknown) => JSON.stringify(v);

  let n = 0;
  const order = async (shop: Shop, lines: Record<string, number>) => {
    const o = await rpc<{ id: string; order_number: number; status: string }>(shop.id, 'create_order', {
      p_items: json(Object.entries(lines).map(([pack_id, packs]) => ({ pack_id, packs }))),
      p_idempotency_key: `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
    });
    // Orders made in one test run can share a timestamp; keep them clearly in the order they were placed.
    await db.pg.query(`update public.orders set created_at = now() - interval '1 day' + $2 * interval '1 second' where id = $1`, [o.id, n]);
    return o;
  };
  const items = (orderId: string) => db.as<{ id: string; pack_id: string; tracked: boolean; ordered: number; set_aside: number; sent: number; closed: number; pending: number; hold: boolean; note: string | null }>(
    admin, 'select * from public.supply_lines where order_id = $1 order by pack_id', [orderId]);
  const line = async (orderId: string, pack?: string) => (await items(orderId)).find((l) => !pack || l.pack_id === pack)!;
  const status = async (orderId: string) => (await db.as<{ status: string }>(admin, 'select status from public.orders where id = $1', [orderId]))[0]!.status;
  const level = async (pack: string) => {
    const [s] = await db.as<{ on_shelf: number; set_aside: number }>(admin, 'select on_shelf, set_aside from public.stock_levels where pack_id = $1', [pack]);
    return s ? { onShelf: s.on_shelf, setAside: s.set_aside, free: s.on_shelf - s.set_aside } : null;
  };
  const count = (pack: string, packs: number, reason: string | null = 'Recount') => rpc(admin, 'stock_count', { p_lines: json([{ pack_id: pack, packs }]), p_reason: reason });
  const change = (pack: string, packs: number, reason: string | null = null) => rpc(admin, 'stock_change', { p_lines: json([{ pack_id: pack, packs }]), p_reason: reason });
  const alerts = (uid: string) => db.pg.query<{ kind: string; title: string; body: string }>('select kind, title, body from public.notifications where user_id = $1 order by created_at', [uid]).then((r) => r.rows);

  return { db, admin, shops, product, rpc, json, order, items, line, status, level, count, change, alerts };
}
export type Office = Awaited<ReturnType<typeof openOffice>>;

/** Everything that must be true whatever anyone has done. Returns what isn't. */
export async function brokenRules(db: Db): Promise<string[]> {
  const checks: Record<string, string> = {
    'history adds up to the count': `select s.pack_id from public.stock_levels s left join (
        select pack_id, sum(shelf_change) a, sum(aside_change) b from public.stock_moves group by 1) m on m.pack_id = s.pack_id
      where s.on_shelf <> coalesce(m.a, 0) or s.set_aside <> coalesce(m.b, 0)`,
    'last history line shows the current count': `select s.pack_id from public.stock_levels s join lateral (
        select on_shelf, set_aside from public.stock_moves m where m.pack_id = s.pack_id order by id desc limit 1) m on true
      where (m.on_shelf, m.set_aside) <> (s.on_shelf, s.set_aside)`,
    'set aside equals what orders hold': `select s.pack_id from public.stock_levels s left join (
        select pack_id, sum(set_aside) n from public.supply_lines where tracked group by 1) l on l.pack_id = s.pack_id
      where s.set_aside <> coalesce(l.n, 0)`,
    'sent equals the deliveries': `select s.id from public.supply_lines s left join (
        select order_item_id, sum(packs) n from public.dispatch_lines group by 1) d on d.order_item_id = s.id
      where s.sent <> coalesce(d.n, 0)`,
    'every order line is followed, with the same number': `select i.id from public.order_items i left join public.supply_lines s on s.id = i.id
      where s.id is null or s.ordered <> i.packs or i.line_pieces <> i.packs * i.pieces_per_pack`,
    'order totals match their lines': `select o.id from public.orders o where o.total_pieces <> (select coalesce(sum(line_pieces), 0) from public.order_items where order_id = o.id)`,
    'finished orders hold and await nothing': `select s.id from public.supply_lines s join public.orders o on o.id = s.order_id where o.status <> 'placed' and s.set_aside + s.pending > 0`,
    'cancelled orders sent nothing': `select s.id from public.supply_lines s join public.orders o on o.id = s.order_id where o.status = 'cancelled' and s.sent > 0`,
    'nobody waits while packs are free': `select s.id from public.supply_lines s join public.orders o on o.id = s.order_id join public.stock_levels l on l.pack_id = s.pack_id
      where s.tracked and not s.hold and s.pending > 0 and o.status = 'placed' and l.on_shelf > l.set_aside`,
    'no empty deliveries': `select d.id from public.dispatches d where not exists (select 1 from public.dispatch_lines l where l.dispatch_id = d.id)`,
  };
  const all = Object.entries(checks).map(([name, sql]) => `select '${name}' as rule where (select count(*) from (${sql}) x) > 0`).join(' union all ');
  return (await db.pg.query<{ rule: string }>(all)).rows.map((r) => r.rule);
}
