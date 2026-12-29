import { describe, expect, it } from 'vitest';
import type { PendingRow, StockRow } from './officeQueries';
import { byProduct, filterPending, matches, matchesFilter, options, shopKey, stockLines } from './stock';

const size = (s: string, on_shelf: number | null, over: Partial<StockRow> = {}): StockRow => ({
  pack_id: `k${s}`, size: s, pieces: 6, sort_order: 0, product_id: 'p1', product_name: 'Rib Vest', image_path: null, company_id: 'c1', company_name: 'Example Mills', trade_id: 't1', trade_name: 'Vests',
  live: true, on_shelf, set_aside: on_shelf === null ? null : 0, free: on_shelf, low_at: null, state: on_shelf === null ? 'not_counted' : on_shelf ? 'ok' : 'out', pending: 0, ...over,
});

describe('stock by product', () => {
  it('adds the sizes up and shows the most urgent state', () => {
    const [p] = byProduct([size('80', 5, { set_aside: 2, free: 3 }), size('85', null), size('90', 2, { state: 'low', pending: 4 })]);
    expect(p).toMatchObject({ onShelf: 7, setAside: 2, free: 5, pending: 4, notCounted: 1, state: 'low' });
    expect(byProduct([size('80', 5), size('85', null)])[0]!.state).toBe('not_counted');
    expect(byProduct([size('80', 5), size('85', 0)])[0]!.state).toBe('out');
  });

  it('keeps products apart when two share a name', () => {
    expect(byProduct([size('80', 1), size('80', 1, { product_id: 'p2' })])).toHaveLength(2);
  });

  it('filters by state, or by packs someone is waiting for', () => {
    const rows = [size('80', 5), size('85', 0, { pending: 3 }), size('90', null)];
    expect(rows.filter((r) => matchesFilter(r, 'out')).map((r) => r.size)).toEqual(['85']);
    expect(rows.filter((r) => matchesFilter(r, 'pending')).map((r) => r.size)).toEqual(['85']);
    expect(rows.filter((r) => matchesFilter(r, 'not_counted')).map((r) => r.size)).toEqual(['90']);
    expect(rows.filter((r) => matchesFilter(r, 'all'))).toHaveLength(3);
  });
});

describe('typing stock in', () => {
  const sizes = [size('80', 5), size('85', null), size('90', 0)];

  it('saves only the boxes that change something', () => {
    expect(stockLines(sizes, { k80: '5', k85: '0', k90: '' }, 'count')).toEqual({ lines: [{ pack_id: 'k85', packs: 0 }], error: null, needsReason: false });
  });

  it('asks for a reason when a known count changes, or packs are taken away', () => {
    expect(stockLines(sizes, { k80: '4' }, 'count').needsReason).toBe(true);
    expect(stockLines(sizes, { k85: '4' }, 'count').needsReason).toBe(false);
    expect(stockLines(sizes, { k80: '2' }, 'remove')).toEqual({ lines: [{ pack_id: 'k80', packs: -2 }], error: null, needsReason: true });
    expect(stockLines(sizes, { k80: '2' }, 'add')).toEqual({ lines: [{ pack_id: 'k80', packs: 2 }], error: null, needsReason: false });
  });

  it('explains what is wrong before anything is sent', () => {
    expect(stockLines(sizes, { k80: '6' }, 'remove').error).toMatch(/only 5/);
    expect(stockLines(sizes, { k85: '1' }, 'add').error).toMatch(/Count size 85 first/);
    for (const bad of ['1.5', '-2', 'ten', '100000']) expect(stockLines(sizes, { k80: bad }, 'count').error).toMatch(/whole number/);
  });
});

describe('pending filters', () => {
  const row = (over: Partial<PendingRow>) => ({ source: 'order', retailer_id: 'r1', shop_name: 'Sample Garments', order_number: 1041, company_id: 'c1', company_name: 'Example Mills', trade_id: 't1', product_name: 'Rib Vest', size: 'M', ...over }) as PendingRow;
  const rows = [row({}), row({ retailer_id: null, source: 'manual', shop_name: 'Corner Shop ', order_number: null }), row({ source: 'office', retailer_id: null, shop_name: 'Office', order_number: null, company_id: 'c2', company_name: 'Sample Knits' })];
  const none = { search: '', companyId: '', tradeId: '', shop: '' };

  it('finds rows by shop, order number, product or company', () => {
    expect(filterPending(rows, none)).toHaveLength(3);
    expect(filterPending(rows, { ...none, search: '1041' })).toEqual([rows[0]]);
    expect(filterPending(rows, { ...none, search: 'vest corner' })).toEqual([rows[1]]);
    expect(filterPending(rows, { ...none, companyId: 'c2' })).toEqual([rows[2]]);
    expect(filterPending(rows, { ...none, shop: 'r1' })).toEqual([rows[0]]);
    expect(filterPending(rows, { ...none, shop: 'name:corner shop' })).toEqual([rows[1]]);
  });

  it('treats a typed shop name the same however it was spaced or capitalised', () => {
    expect(shopKey(row({ source: 'manual', retailer_id: null, shop_name: ' corner SHOP' }))).toBe(shopKey(rows[1]!));
  });

  it('lists each filter choice once, by name', () => {
    expect(options(rows, (r) => r.company_id, (r) => r.company_name)).toEqual([{ value: 'c1', label: 'Example Mills' }, { value: 'c2', label: 'Sample Knits' }]);
  });

  it('matches every word, in any order', () => {
    expect(matches('vest rib', 'Rib Vest')).toBe(true);
    expect(matches('vest bra', 'Rib Vest', null)).toBe(false);
  });
});
