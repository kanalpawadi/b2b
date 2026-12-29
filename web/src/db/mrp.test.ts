import { beforeAll, describe, expect, it } from 'vitest';
import { createDb, type Db } from './testDb';

const LIVE_BEFORE = '20261113000000_scheduled_updates.sql';

async function seed(db: Db) {
  const admin = await db.addUser({ requested_role: 'admin', full_name: 'Office Admin' }, 'office@example.test');
  const shop = await db.addUser({ full_name: 'Shop Owner' }, 'shop@example.test');
  await db.pg.query(`update public.profiles set shop_name = 'Test Shop', status = 'active' where id = $1`, [shop]);
  await db.pg.query(`update public.profiles set role = 'admin', status = 'active' where id = $1`, [admin]);
  await db.as(admin, `insert into public.companies (name, logo_path) values ('Test Mills', 'logo.webp')`);
  const [company] = await db.as<{ id: string }>(admin, 'select id from public.companies');
  const [product] = await db.as<{ id: string }>(admin,
    `select id from public.save_product(null, $1, null, 'Vests', array['M','L'], 'Cotton vest', 249, null,
       array['White'], array['M','L'], array['https://example.test/vest.jpg'], 6, true)`, [company!.id]);
  return { admin, shop, product: product!.id };
}

describe('MRP is for admins only', () => {
  let db: Db;
  let ids: Awaited<ReturnType<typeof seed>>;

  beforeAll(async () => {
    db = await createDb();
    ids = await seed(db);
  }, 60_000);

  it('gives an admin the MRP of a product', async () => {
    const [row] = await db.as<{ mrp: string }>(ids.admin, 'select public.product_mrp($1) as mrp', [ids.product]);
    expect(Number(row!.mrp)).toBe(249);
  });

  it('refuses a retailer, whichever way they ask', async () => {
    await expect(db.as(ids.shop, 'select public.product_mrp($1)', [ids.product])).rejects.toThrow(/only admins/i);
    await expect(db.as(ids.shop, 'select mrp from public.products')).rejects.toThrow(/permission denied/i);
    await expect(db.as(ids.shop, 'select * from public.products')).rejects.toThrow(/permission denied/i);
    await expect(db.as(ids.shop, 'select id from public.products where mrp > 100')).rejects.toThrow(/permission denied/i);
  });

  it('still lets a retailer read the catalogue, and an admin edit it', async () => {
    const rows = await db.as<{ name: string }>(ids.shop, 'select id, name, sizes, pack_of from public.products');
    expect(rows.map((r) => r.name)).toEqual(['Cotton vest']);
    const edited = await db.as<{ mrp: string }>(ids.admin,
      `select mrp from public.save_product($1, (select company_id from public.products where id = $1),
         (select trade_id from public.products where id = $1), null, '{}', 'Cotton vest', 299, null,
         array['White'], array['M','L'], array['https://example.test/vest.jpg'], 6, true)`, [ids.product]);
    expect(Number(edited[0]!.mrp)).toBe(299);
  });

  it('is a real change: before these files a retailer could read it', async () => {
    const old = await createDb({ upTo: LIVE_BEFORE });
    const before = await seed(old);
    const [row] = await old.as<{ mrp: string }>(before.shop, 'select mrp from public.products');
    expect(Number(row!.mrp)).toBe(249);
  }, 60_000);

  it('can be run twice, and part 2 refuses to run before part 1', async () => {
    const files = import.meta.glob<string>('../../../supabase/migrations/20261229*.sql', { query: '?raw', import: 'default', eager: true });
    const [one, two] = Object.entries(files).sort(([a], [b]) => a.localeCompare(b)).map(([, sql]) => sql);
    await db.pg.exec(one!);
    await db.pg.exec(two!);
    await db.pg.exec('drop function public.product_mrp(uuid)');
    await expect(db.pg.exec(two!)).rejects.toThrow(/20261229000000_mrp_for_admins/);
    await db.pg.exec(one!);
  });
});
