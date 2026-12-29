// Sample shops, products and orders for the local copy. Every name is made up.
// Everything goes in through the app's own database functions, as the people
// who would do it, so the sample can't break a rule the app keeps.
import { randomUUID } from 'node:crypto';
import { asUser, callFunction } from './server.mjs';

/** For the sample accounts on this computer only. */
export const PASSWORD = 'local-test-only';
export const ADMIN = 'office@example.test';
export const SHOP = 'shop@example.test';

const SHOPS = [
  ['Sample Garments', 'Asha Sample', 'Pune', SHOP], ['New Look Hosiery', 'Ravi Example', 'Nashik'], ['City Innerwear', 'Meena Demo', 'Mumbai'],
  ['Lucky Dresses', 'Imran Test', 'Nagpur'], ['Shree Example Stores', 'Kiran Sample', 'Solapur'], ['Family Fashion', 'Joseph Demo', 'Kolhapur'],
];
const LETTERS = ['S', 'M', 'L', 'XL', 'XXL'];
const CHEST = ['80', '85', '90', '95', '100'];
const CATEGORIES = [
  ['Vests', CHEST, ['Cotton Rib Vest', 'Fine Knit Sando', 'Round Neck Vest', 'Gym Vest']], ['Briefs', CHEST, ['Classic Brief', 'Pocket Brief', 'Stretch Brief']],
  ['Trunks', LETTERS, ['Long Trunk', 'Printed Trunk', 'Sports Trunk']], ['Bras', ['30', '32', '34', '36', '38'], ['Everyday Cotton Bra', 'Moulded Bra', 'Sports Bra']],
  ['Panties', LETTERS, ['Cotton Hipster', 'Printed Panty', 'Lace Trim Panty']], ['Slips', LETTERS, ['Adjustable Slip', 'Long Camisole']],
  ['Nighties', ['L', 'XL', 'XXL'], ['Floral Nighty', 'Front Button Nighty with Side Pocket', 'Alpine Nighty']], ['Night suits', ['M', 'L', 'XL', 'XXL'], ['Printed Night Suit', 'Hosiery Pyjama Set']],
  ['Thermals', CHEST, ['Full Sleeve Thermal', 'Thermal Set']], ['Handkerchiefs', ['Free Size'], ['Cotton Handkerchief']],
];
const BRANDS = [['Example Mills', [0, 1, 2, 8]], ['Sample Knits', [3, 4, 5]], ['Demo Hosiery Works', [0, 1, 2, 9]], ['Test Apparel', [6, 7]], ['Placeholder Textiles', [3, 4, 6, 7, 8]]];

// Drawn stand-ins for photos: tall, wide and square, so each shape is seen in its frame.
const SHAPES = [[900, 1200], [1200, 800], [1000, 1000]];
const DYES = ['#8d99b8', '#c98f7d', '#8fae97', '#d9b36c', '#a59ab5', '#b9b2a4'];
const svg = (w, h, inner) => ({ type: 'image/svg+xml', data: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${inner}</svg>`) });
function photo(n) {
  const [w, h] = SHAPES[n % 3];
  const r = Math.min(w, h) / 200;
  return svg(w, h, `<rect width="${w}" height="${h}" fill="#f7f5f1"/><g transform="translate(${w / 2 - 100 * r} ${h / 2 - 100 * r}) scale(${r})" stroke="#0002" stroke-width="1.5">
    <path fill="${DYES[n % 6]}" d="M66 20 C78 40 122 40 134 20 L168 36 L184 84 L156 92 L150 74 L152 182 L48 182 L50 74 L44 92 L16 84 L32 36 Z"/><path fill="none" stroke="#fff9" stroke-dasharray="5 4" d="M54 172 H146"/></g>`);
}
const logo = (name, n) => svg(400, 400, `<rect width="400" height="400" fill="#fff"/><circle cx="200" cy="200" r="150" fill="${DYES[n]}"/><text x="200" y="245" font-family="Georgia" font-size="130" fill="#fff" text-anchor="middle">${name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</text>`);

/** Fills the database, and returns the sign-ins and pictures it made. */
export async function seed(pg) {
  const passwords = new Map();
  const files = new Map();
  const addUser = async (email, full_name) => {
    const { rows: [u] } = await pg.query('insert into auth.users (email, raw_user_meta_data, email_confirmed_at) values ($1, $2, now()) returning id', [email, JSON.stringify({ full_name })]);
    passwords.set(email, { id: u.id, password: PASSWORD });
    return u.id;
  };
  const call = (uid, fn, args) => asUser(pg, uid, (tx) => callFunction(tx, fn, args));
  const sql = (uid, text, values = []) => asUser(pg, uid, async (tx) => (await tx.query(text, values)).rows);

  const admin = await addUser(ADMIN, 'Office Admin');
  await pg.query(`update public.profiles set role = 'admin', status = 'active', is_owner = true where id = $1`, [admin]);
  const shops = [];
  for (const [i, [shop, owner, city, email]] of SHOPS.entries()) {
    const id = await addUser(email ?? `shop${i + 1}@example.test`, owner);
    await pg.query(`update public.profiles set shop_name = $2, status = 'active', phone = $3, area = 'Main Road', city = $4, state = 'Maharashtra', gst_number = $5 where id = $1`,
      [id, shop, `9198000000${String(i).padStart(2, '0')}`, city, i % 2 ? null : `27ABCDE12${30 + i}F1Z5`]);
    shops.push(id);
  }

  for (let i = 0; i < 6; i++) files.set(`product-images/sample/photo${i}.jpg`, photo(i));
  const designs = [];
  for (const [b, [brand, cats]] of BRANDS.entries()) {
    const [{ id: company }] = await sql(admin, `insert into public.companies (name, logo_path) values ($1, $2) returning id`, [brand, `sample/brand${b}.png`]);
    files.set(`company-logos/sample/brand${b}.png`, logo(brand, b));
    for (const c of cats) {
      const [category, sizes, names] = CATEGORIES[c];
      for (const [n, base] of names.entries()) {
        const p = await call(admin, 'save_product', {
          p_id: null, p_company_id: company, p_trade_id: null, p_trade_name: category, p_trade_sizes: sizes, p_name: base, p_mrp: 90 + 30 * n + 10 * b,
          p_description: n ? null : 'Soft combed cotton. Pre-shrunk, with flat seams.', p_colours: [['White'], ['Navy', 'Black', 'Grey'], ['Skin', 'White', 'Black']][n % 3],
          p_sizes: n === 2 ? sizes.slice(0, -1) : sizes, p_image_paths: Array.from({ length: 1 + (n % 3) }, (_, i) => `sample/photo${(b + c + n + i) % 6}.jpg`), p_pack_of: [6, 10, 12, 3][(b + n) % 4], p_is_active: true,
        });
        const packs = await sql(admin, 'select id, label from public.product_packs where product_id = $1 order by sort_order', [p.id]);
        designs.push({ id: p.id, brand: b, packs });
      }
    }
  }
  await pg.query(`update public.products set created_at = now() - (random() * 60 + 5) * interval '1 day'`);
  await sql(admin, `insert into public.announcements (title, body) values ('Orders placed on Sunday go out on Monday', 'Our godown is closed on Sundays.')`);

  await pg.query(`update public.announcements a set created_at = p.created_at, publish_at = p.created_at from public.products p where p.id = a.product_id`);

  // A repeatable shuffle, so the sample looks the same every time.
  let s = 7;
  const roll = (n) => { s = (s * 48271) % 2147483647; return s % n; };
  const order = async (shop, lines, hoursAgo, note = null) => {
    const want = new Map();
    for (const [pack, packs] of lines) want.set(pack, (want.get(pack) ?? 0) + packs);
    const o = await call(shop, 'create_order', { p_items: [...want].map(([pack_id, packs]) => ({ pack_id, packs })), p_idempotency_key: randomUUID(), p_note: note });
    await pg.query(`update public.orders set created_at = now() - $2 * interval '1 hour' where id = $1`, [o.id, hoursAgo]);
    return o.id;
  };
  const some = (from, designsWanted, most) => Array.from({ length: designsWanted }).flatMap(() => {
    const d = from[roll(from.length)];
    return d.packs.filter(() => roll(3)).map((k) => [k.id, 1 + roll(most)]);
  });

  // Before any stock was counted.
  for (let i = 0; i < 14; i++) {
    const id = await order(shops[i % shops.length], [...some(designs, 3, 6), [designs[i].packs[0].id, 2]], 800 - i * 50);
    await call(admin, 'set_order_status', i === 5 ? { p_order_id: id, p_status: 'cancelled', p_reason: 'Ordered twice' } : { p_order_id: id, p_status: 'completed' });
    await pg.query(`update public.orders set completed_at = created_at + interval '1 day' where id = $1 and status = 'completed'`, [id]);
    await pg.query(`update public.dispatches d set sent_at = o.completed_at from public.orders o where o.id = d.order_id and o.id = $1 and o.status = 'completed'`, [id]);
  }

  // The first two brands have been counted; the rest are still to do.
  const counted = designs.filter((d) => d.brand < 2);
  await call(admin, 'stock_count', { p_lines: counted.flatMap((d) => d.packs.map((k) => ({ pack_id: k.id, packs: roll(5) ? 3 + roll(22) : 0 }))), p_reason: null });
  await call(admin, 'stock_set_low', { p_lines: counted.flatMap((d) => d.packs.map((k) => ({ pack_id: k.id, packs: 5 }))) });

  const recent = [];
  for (let i = 0; i < 9; i++) recent.push(await order(shops[i % shops.length], some(counted, 2 + (i % 2), 14).concat(i % 3 ? [] : some(designs, 1, 5)), 60 - i * 6.5, i === 4 ? 'Please send by the morning transport.' : null));
  await call(admin, 'admin_send_ready', { p_order_id: recent[0] });
  await call(admin, 'admin_send_ready', { p_order_id: recent[1] });
  await call(admin, 'pending_entry_save', { p_id: null, p_pack_id: counted[1].packs[1].id, p_packs: 5, p_shop_name: 'Corner Shop (phone)', p_note: 'Asked on the phone' });
  await call(admin, 'pending_entry_save', { p_id: null, p_pack_id: counted[2].packs[0].id, p_packs: 10 });
  for (const shop of shops.slice(0, 4)) for (let i = 0; i < 6; i++) await call(shop, 'note_cart_add', { p_product_id: designs[roll(designs.length)].id });
  return { passwords, files };
}
