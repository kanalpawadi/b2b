import { expect, it } from 'vitest';
import { brokenRules, openOffice } from './shopFixture';

/** Repeatable "random" numbers, so a failure can be run again. */
function dice(seed: number) {
  let s = seed;
  return (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return Math.floor((s / 2 ** 32) * n);
  };
}

it('keeps every count right through hundreds of random actions', async () => {
  const o = await openOffice();
  const roll = dice(20261229);
  const pick = <T,>(list: T[]) => list[roll(list.length)]!;
  const p = await o.product('Cotton vest', ['S', 'M', 'L']);
  const q = await o.product('Classic brief', ['M', 'L'], { company: 'Company Y', category: 'Briefs' });
  const packs = [...Object.values(p.pack), ...Object.values(q.pack)];
  for (const k of packs.slice(0, 4)) await o.count(k, roll(12)); // the fifth stays uncounted for a while

  const orders: string[] = [];
  const admin = (fn: string, args: Record<string, unknown>) => o.rpc<any>(o.admin, fn, args);
  const randomLine = async () => pick(await o.db.as<{ id: string; order_id: string; pack_id: string; set_aside: number; pending: number; closed: number }>(o.admin, 'select * from public.supply_lines order by id'));

  const actions: Record<string, () => Promise<unknown>> = {
    order: async () => orders.push((await o.order(pick(o.shops), { [pick(packs)]: 1 + roll(9), [pick(packs)]: 1 + roll(9) })).id),
    receive: () => o.change(pick(packs), 1 + roll(15)),
    remove: () => o.change(pick(packs), -1 - roll(6), 'Damaged'),
    recount: () => o.count(pick(packs), roll(20)),
    send: () => admin('admin_send_ready', { p_order_id: pick(orders) }),
    closeRest: () => admin('admin_close_rest', { p_order_id: pick(orders) }),
    cancel: () => admin('set_order_status', { p_order_id: pick(orders), p_status: 'cancelled' }),
    reopen: async () => {
      const shut = await o.db.as<{ id: string }>(o.admin, `select id from public.orders where status <> 'placed' order by order_number`);
      if (!shut.length) throw new Error('Nothing to reopen');
      await admin('admin_reopen_order', { p_order_id: pick(shut).id });
    },
    remove_order: async () => { if (roll(4)) throw new Error('Not this time');
      await admin('admin_delete_order', { p_id: pick(orders) });
    },
    aside: async () => { const l = await randomLine(); await admin('admin_set_aside', { p_item_id: l.id, p_packs: roll(l.set_aside + l.pending + 1) }); },
    move: async () => {
      const pairs = await o.db.as<{ a: string; b: string }>(o.admin, `select a.id as a, b.id as b from public.supply_lines a
        join public.supply_lines b on b.pack_id = a.pack_id and b.id <> a.id where a.set_aside > 0 and b.pending > 0 order by 1, 2`);
      if (pairs.length) { const { a, b } = pick(pairs); await admin('admin_move_aside', { p_from_item: a, p_to_item: b, p_packs: 1 + roll(3) }); }
      else throw new Error('Nothing to move');
    },
    pending: async () => { const l = await randomLine(); await admin('admin_set_pending', { p_item_id: l.id, p_packs: roll(l.pending + l.closed + 1) }); },
    entry: () => admin('pending_entry_save', { p_id: null, p_pack_id: pick(packs), p_packs: 1 + roll(9), p_shop_name: pick(['', 'Phone Shop']) }),
    entryToOrder: async () => {
      const open = await o.db.as<{ id: string }>(o.admin, `select id from public.pending_entries where status = 'open' and source = 'manual' order by id`);
      if (!open.length) throw new Error('No open entry');
      orders.push((await admin('pending_entries_to_order', { p_ids: [pick(open).id] })).id);
    },
    total: async () => {
      const pack = pick(packs);
      const [m] = await o.db.as<{ pending: number }>(o.admin, 'select pending from public.master_list where pack_id = $1', [pack]);
      const want = roll(12);
      await admin('pending_set_total', { p_pack_id: pack, p_total: want, p_expected: m?.pending ?? 0, p_apply: true });
      const [after] = await o.db.as<{ pending: number }>(o.admin, 'select pending from public.master_list where pack_id = $1', [pack]);
      expect(after?.pending ?? 0).toBe(want);
    },
    edit: async () => {
      const id = pick(orders);
      const lines = await o.items(id);
      const keep = lines.filter(() => roll(4) > 0).map((l) => ({ item_id: l.id, packs: 1 + roll(14) }));
      await admin('admin_edit_order', { p_id: id, p_items: o.json([...keep, ...(roll(2) ? [{ pack_id: pick(packs), packs: 1 + roll(6) }] : [])]), p_retailer_id: pick(o.shops).id });
    },
    correct: async () => {
      const sent = await o.db.as<{ id: string; order_id: string }>(o.admin, 'select id, order_id from public.dispatches order by order_id, number');
      if (!sent.length) throw new Error('Nothing sent yet');
      const d = pick(sent);
      const lines = await o.items(d.order_id);
      await admin('admin_correct_dispatch', { p_dispatch_id: d.id, p_lines: o.json(lines.map((l) => ({ item_id: l.id, packs: roll(8) }))), p_reason: 'Miscounted' });
    },
  };

  const names = Object.keys(actions);
  const done: Record<string, number> = {};
  for (let i = 0; i < 600; i++) {
    const name = i < 12 ? 'order' : pick(names);
    // Many random actions are refused (nothing to send, already cancelled…). A refusal must change nothing.
    try {
      await actions[name]!();
      done[name] = (done[name] ?? 0) + 1;
    } catch (e) {
      const message = (e as Error).message;
      expect(message, `${name} failed in a way a person shouldn't see`).not.toMatch(/violates|constraint|null value|syntax|ambiguous|does not exist|deadlock/i);
    }
    expect(await brokenRules(o.db), `after step ${i}: ${name}`).toEqual([]);
  }
  for (const n of names) expect(done[n] ?? 0, `${n} never succeeded, so it wasn't tested`).toBeGreaterThan(3);
}, 180_000);
