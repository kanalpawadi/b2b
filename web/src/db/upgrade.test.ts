import { expect, it } from 'vitest';
import { brokenRules } from './shopFixture';
import { createDb } from './testDb';

const files = import.meta.glob<string>('../../../supabase/migrations/2026123*.sql', { query: '?raw', import: 'default', eager: true });
const NEW = Object.entries(files).sort(([a], [b]) => a.localeCompare(b));

/** The live database today, with one order in each state, made by the live site's own calls. */
async function liveToday() {
  const db = await createDb({ upTo: '20261113000000_scheduled_updates.sql' });
  const admin = await db.addUser({ full_name: 'Office Admin' }, 'office@example.test');
  await db.pg.query(`update public.profiles set role = 'admin', status = 'active', is_owner = true where id = $1`, [admin]);
  const shop = await db.addUser({ full_name: 'Shop Owner' }, 'shop@example.test');
  await db.pg.query(`update public.profiles set shop_name = 'Shop A', status = 'active', phone = '919800000000', city = 'Pune', state = 'Maharashtra' where id = $1`, [shop]);
  await db.as(admin, `insert into public.companies (name, logo_path) values ('Company X', 'x.webp')`);
  await db.as(admin, `select public.save_product(null, (select id from public.companies), null, 'Vests', array['M'], 'Cotton vest', 249, null, array['White'], array['M'], array['https://example.test/p.jpg'], 6, true)`);
  const pack = (await db.pg.query<{ id: string }>('select id from public.product_packs')).rows[0]!.id;
  let n = 0;
  const place = async () => (await db.as<{ id: string }>(shop, `select id from public.create_order($1, $2, null)`,
    [JSON.stringify([{ pack_id: pack, packs: 3 }]), `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`]))[0]!.id;
  const set = (uid: string, id: string, status: string) => db.as(uid, 'select public.set_order_status($1, $2::public.order_status)', [id, status]);
  return { db, admin, shop, pack, place, set };
}
const upgrade = async (db: Awaited<ReturnType<typeof createDb>>) => { for (const [, sql] of NEW) await db.pg.exec(sql); };

it('brings in the orders already there, and is safe to run twice', async () => {
  const { db, admin, shop, place, set } = await liveToday();
  const [open, done, dropped] = [await place(), await place(), await place()];
  await set(admin, done, 'completed');
  await set(shop, dropped, 'cancelled');
  const before = (await db.pg.query('select * from public.orders order by id')).rows;
  await upgrade(db);
  await upgrade(db);
  expect((await db.pg.query('select * from public.orders order by id')).rows).toEqual(before);
  const lines = await db.as<{ order_id: string }>(admin, 'select order_id, tracked, set_aside, sent, closed, pending from public.supply_lines');
  const of = (id: string) => lines.find((l) => l.order_id === id);
  expect(of(open)).toMatchObject({ tracked: false, set_aside: 3, sent: 0, closed: 0, pending: 0 });
  expect(of(done)).toMatchObject({ set_aside: 0, sent: 3, closed: 0 });
  expect(of(dropped)).toMatchObject({ set_aside: 0, sent: 0, closed: 3 });
  expect((await db.as(admin, 'select * from public.dispatches')).length).toBe(1);
  expect(await brokenRules(db)).toEqual([]);
}, 60_000);

it('leaves today’s live site working until the new one is up', async () => {
  const { db, admin, shop, pack, place, set } = await liveToday();
  await upgrade(db);
  const [a, b] = [await place(), await place()];
  await set(admin, a, 'completed');
  await set(shop, b, 'cancelled');
  // The live site's product page still saves, and still reads the columns it asks for.
  await db.as(admin, `select public.save_product((select id from public.products), (select id from public.companies), null, 'Vests', array['M','L'], 'Cotton vest', 249, null, array['White'], array['M','L'], array['https://example.test/p.jpg'], 6, true)`);
  expect((await db.as<{ id: string; label: string }>(shop, 'select id, label from public.product_packs order by sort_order')).map((p) => p.label)).toEqual(['M', 'L']);
  expect((await db.as<{ id: string }>(shop, `select id from public.product_packs where label = 'M'`))[0]!.id).toBe(pack);
  expect((await db.as<{ status: string }>(shop, 'select status from public.orders order by order_number')).map((o) => o.status)).toEqual(['completed', 'cancelled']);
  expect(await brokenRules(db)).toEqual([]);
}, 60_000);

it('takes the MRP file last, after the new site is live', async () => {
  const { db, admin, shop } = await liveToday();
  const mrp = import.meta.glob<string>('../../../supabase/migrations/20261229*.sql', { query: '?raw', import: 'default', eager: true });
  const [first, last] = Object.entries(mrp).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
  await db.pg.exec(first!);
  await upgrade(db);
  await db.pg.exec(last!);
  await expect(db.as(shop, 'select mrp from public.products')).rejects.toThrow(/permission denied/);
  await expect(db.as(admin, 'select mrp from public.products')).rejects.toThrow(/permission denied/);
  const page = JSON.stringify(await db.as(shop, 'select public.catalogue_page()'));
  expect(page).toContain('Cotton vest');
  // The price as a value, not the digits: ids and times can hold 249 by chance.
  expect(page).not.toMatch(/mrp|price|:"?249(\.0+)?[",}\]]/i);
}, 60_000);
