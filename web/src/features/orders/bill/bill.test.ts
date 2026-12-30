import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import type { MasterRow, PendingRow, StockRow } from '../../../lib/officeQueries';
import { paginate } from '../../documents/paginate';
import { masterReport, masterSheet, pendingReport, pendingSheet, reportTotals, stockReport } from '../../documents/report';
import { reportWorkbook } from '../../documents/reportExcel';
import { columnName, type workbook } from '../../documents/workbook';
import { fileSafe } from '../../documents/save';
import { billRows, billTotals, dispatchDoc, orderDoc, orderedSizes, pendingDoc } from './data';
import { billWorkbook } from './excel';
import { sampleBill, sampleOrder } from './sample';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
const images = { logo: png, screen: png, print: png };

async function open(book: ReturnType<typeof workbook>) {
  const files = unzipSync(new Uint8Array(await book.toArrayBuffer()));
  return { files, xml: (path: string) => strFromU8(files[path]!) };
}
const openWorkbook = (data = sampleBill()) => open(billWorkbook(data, images));

describe('bill rows', () => {
  it('puts every size of a design on one row and adds up the packs and pieces', () => {
    const { rows } = sampleBill(2);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: 'Cotton Rib Vest 1', trade: 'Vests', packs: 6, pieces: 36, qty: { '80': 6, '85': 12, '90': 18 } });
    expect(rows[0]!.sizes).toEqual(['80', '85', '90']); // 95 wasn't ordered
    expect(billTotals(rows)).toEqual({ packs: 12, pieces: 72 });
  });

  it('keeps a product that has since been deleted', () => {
    const items = sampleOrder(1).order.items.map((i) => ({ ...i, product_id: null }));
    const rows = billRows(items, new Map());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ trade: null, pieces: 36 });
  });

  it('lists the ordered sizes smallest first', () => {
    expect(orderedSizes(sampleBill(2).rows)).toEqual(['S', 'M', 'L', '80', '85', '90']);
  });

  it('names the file after the order', () => {
    expect(orderDoc(sampleOrder().order).fileName).toBe('MSC-Bill-1042');
    expect(fileSafe('Shree “New” Look / Hosiery')).toBe('Shree-New-Look-Hosiery');
    expect(fileSafe('***')).toBe('shop');
  });

  it('stamps a cancelled order and gives the reason', () => {
    const doc = orderDoc(sampleOrder(1, { status: 'cancelled', cancel_reason: 'Ordered twice' }).order);
    expect(doc).toMatchObject({ stamp: 'CANCELLED', status: { label: 'Cancelled' } });
    expect(doc.notes.at(-1)).toEqual({ label: 'Cancelled', text: 'Ordered twice', bad: true });
  });
});

const pending = (over: Partial<PendingRow>): PendingRow => ({
  source: 'order', entry_id: 'e1', order_id: 'o1', order_number: 1043, retailer_id: 'r1', shop_name: 'Sample Garments', city: 'Pune', phone: null, company_id: 'c1', company_name: 'Example Mills', trade_id: 't1', trade_name: 'Vests',
  product_id: 'p0', product_name: 'Cotton Rib Vest', image_path: null, pack_id: 'k80', size: '80', sort_order: 0, pieces: 6, ordered: 10, sent: 4, set_aside: 1, closed: 0, pending: 5, hold: false, note: null, created_at: '2026-12-29T09:30:00Z', ...over,
});

describe('the other two bills', () => {
  it('lists only what one delivery took', () => {
    const { order, products } = sampleOrder(2);
    const { doc, items } = dispatchDoc(order, { number: 2, sent_at: '2026-12-30T05:00:00Z', lines: [{ order_item_id: 'p0-85', packs: 1 }, { order_item_id: 'p1-L', packs: 3 }] });
    expect(doc).toMatchObject({ kicker: 'DISPATCH BILL', title: '#1042-2', at: '2026-12-30T05:00:00Z', fileName: 'MSC-Dispatch-1042-2' });
    const rows = billRows(items, products);
    expect(rows.map((r) => [r.name, r.qty])).toEqual([['Cotton Rib Vest 1', { '85': 6 }], ['Classic Brief 2', { L: 18 }]]);
    expect(billTotals(rows)).toEqual({ packs: 4, pieces: 24 }); // pieces follow what was sent, not what was ordered
  });

  it('adds up everything a shop is waiting for, across its orders', () => {
    const { doc, items } = pendingDoc([pending({}), pending({ order_number: 1041, pending: 2 }), pending({ source: 'manual', order_number: null, size: '85', pending: 1 })]);
    expect(doc).toMatchObject({ kicker: 'PENDING BILL', title: '8 packs', fileName: 'MSC-Pending-Sample-Garments' });
    expect(doc.notes).toEqual([{ label: 'From orders', text: '#1041, #1043' }]);
    const rows = billRows(items, new Map());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ packs: 8, pieces: 48, qty: { '80': 42, '85': 6 } });
  });
});

describe('lists as documents', () => {
  const master = { pack_id: 'k80', company_id: 'c1', company_name: 'Example <&> Mills', trade_id: 't1', trade_name: 'Vests', product_id: 'p0', product_name: '=1+1', image_path: null, size: '80', sort_order: 0, pieces: 6, shops: 2, pending: 9, pending_pieces: 54, waiting_since: '2026-12-29T09:30:00Z', counted: true } as MasterRow;
  const at = new Date('2026-12-29T09:30:00Z');

  it('has one value for every column', () => {
    const stock = { pack_id: 'k', size: '80', pieces: 6, sort_order: 0, product_id: 'p', product_name: 'Vest', image_path: null, company_id: 'c', company_name: 'Mills', trade_id: 't', trade_name: 'Vests', live: true, on_shelf: null, set_aside: null, free: null, low_at: null, state: 'not_counted', pending: 0 } as StockRow;
    for (const r of [stockReport([stock], 'Mills', [], at), pendingReport([pending({})], 'All shops', [], at), masterReport([master], 'All companies', [], at)]) {
      expect(r.rows[0]).toHaveLength(r.columns.length);
      expect(r.columns.reduce((s, c) => s + (c.px ?? 0), 0)).toBeLessThan(714 - 120); // room left for the product's name
      expect(r.columns.filter((c) => !c.px)).toHaveLength(1);
    }
  });

  it('lays the pending list out like the office’s own Excel sheet', async () => {
    const one = (size: string, n: number, more: object = {}) => pending({ size, pending: n, product_id: 'p1', order_id: 'o1', ...more });
    const r = pendingSheet([one('S', 2), one('30', 1), one('XXL', 4), one('6xl', 5), one('90', 7), one('Free size', 3), one('M', 9, { order_id: 'o2' })], new Map([['p1', ['White', 'Navy']]]), 'All shops', [], at);
    expect(r.columns.map((c) => c.label)).toEqual(['Company', 'Product', 'Category', 'Color', '28', '30', '32', '34', '36', '38', '40', '42', '44', '46', '90', 'Free size', 'Retailer name', 'Date']);
    expect(r.columns.slice(4, 14).map((c) => c.under)).toEqual(['', 'S', 'M', 'L', 'XL', '2XL', '3XL', '4XL', '5XL', '6XL']);
    expect(r.rows).toHaveLength(2); // one line for each order
    const all = r.rows.map((row) => row.slice(3, 16));
    expect(all).toContainEqual(['White, Navy', null, 3, null, null, null, 4, null, null, null, 5, 7, 3]);
    expect(all).toContainEqual(['White, Navy', null, null, 9, null, null, null, null, null, null, null, null, null]);
    expect(reportTotals(r).reduce<number>((s, n) => s + (n ?? 0), 0)).toBe(31); // every pending pack is on the sheet

    const { xml } = await open(reportWorkbook(r, images));
    const [, top, low] = /Print_Titles" localSheetId="0">'Pending list'!\$(\d+):\$(\d+)</.exec(xml('xl/workbook.xml'))!;
    expect(Number(low)).toBe(Number(top) + 1);
    expect(xml('xl/worksheets/sheet1.xml')).toContain(`<autoFilter ref="A${low}:R${Number(low) + 2}"/>`);
  });

  it('puts each product on one line of the master sheet', () => {
    const r = masterSheet([{ ...master, size: 'S', pending: 2 }, { ...master, size: '3XL', pending: 4 }, { ...master, size: '80', pending: 5 }], new Map(), 'All companies', [], at);
    expect(r.columns.map((c) => c.label)).toEqual(['Company', 'Product', 'Category', 'Color', '28', '30', '32', '34', '36', '38', '40', '42', '44', '46', '80']);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]!.slice(3)).toEqual([null, null, 2, null, null, null, null, 4, null, null, null, 5]);
  });

  it('adds up packs and pieces but not pack sizes or shops', () => {
    const r = masterReport([master, { ...master, pending: 3, pending_pieces: 18 }], 'All companies', [], at);
    expect(reportTotals(r)).toEqual([null, null, null, null, null, null, 12, 72]);
  });

  it('opens in Excel with filters, totals that follow them, and the logo behind', async () => {
    const { xml } = await open(reportWorkbook(masterReport([master, master], 'Mills & Co <1>', ['2 shops'], at), images));
    const sheet = xml('xl/worksheets/sheet1.xml');
    const heading = Number(/Print_Titles" localSheetId="0">'Master list'!\$(\d+):/.exec(xml('xl/workbook.xml'))![1]);
    expect(sheet).toContain(`<autoFilter ref="A${heading}:H${heading + 2}"/>`);
    expect(sheet).toContain(`<f>SUBTOTAL(109,G${heading + 1}:G${heading + 2})</f><v>18</v>`);
    const order = ['</sheetData>', '<autoFilter', '<mergeCells', '<printOptions', '<headerFooter>', '<drawing', '<legacyDrawingHF', '<picture'].map((t) => sheet.indexOf(t));
    expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true);
    // A product name is never run as a formula, and odd characters don't break the file.
    expect(sheet).not.toContain('<f>1+1</f>');
    expect(xml('xl/sharedStrings.xml')).toContain('=1+1');
    expect(sheet).toContain('Mills &#38;&#38; Co &#60;1&#62;');
  });
});

describe('splitting a document into pages', () => {
  const heights = (n: number) => ({ top: 300, head: 30, rows: Array<number>(n).fill(40), total: 30, closing: 200 });

  it('keeps a short bill on one page', () => {
    expect(paginate(heights(5), 1000)).toEqual([{ from: 0, to: 5, first: true, total: true, closing: true }]);
  });

  it('never loses, repeats or overfills a row, however long the bill', () => {
    for (let n = 1; n <= 120; n++) {
      const h = heights(n);
      const pages = paginate(h, 1000);
      expect(pages[0]!.from).toBe(0);
      pages.forEach((p, i) => {
        if (i) expect(p.from).toBe(pages[i - 1]!.to);
        const rows = p.to - p.from;
        const used = (p.first ? h.top : 0) + (rows ? h.head : 0) + rows * 40 + (p.total ? h.total : 0) + (p.closing ? h.closing : 0);
        expect(used).toBeLessThanOrEqual(1000);
      });
      expect(pages.at(-1)!.to).toBe(n);
      expect(pages.filter((p) => p.total)).toHaveLength(1);
      expect(pages.filter((p) => p.closing)).toHaveLength(1);
    }
  });

  it('still finishes when one row is taller than a page', () => {
    expect(paginate({ top: 10, head: 10, rows: [5000, 40], total: 10, closing: 10 }, 1000).at(-1)!.to).toBe(2);
  });
});

describe('the Excel bill', () => {
  it('has a column per size, and totals Excel can recalculate', async () => {
    const { xml } = await openWorkbook();
    const strings = xml('xl/sharedStrings.xml');
    for (const s of ['Mukesh Sales Corporation', 'ORDER BILL', '#1042', 'Sample Garments', 'GSTIN: 27ABCDE1234F1Z5', 'Trade name', 'TOTAL']) expect(strings).toContain(s);
    const sheet = xml('xl/worksheets/sheet1.xml');
    // 4 fixed columns, then S M L XL 80 85 90, then packs (L) and pieces (M).
    expect(sheet).toMatch(/<f>SUM\(E\d+:K\d+\)<\/f><v>36<\/v>/);
    expect(sheet).toMatch(/<f>SUM\(L\d+:L\d+\)<\/f><v>18<\/v>/);
    expect(sheet).toMatch(/<f>SUM\(M\d+:M\d+\)<\/f><v>108<\/v>/);
  });

  it('carries the logo at the top, behind the cells and behind printed pages', async () => {
    const { files, xml } = await openWorkbook();
    const sheet = xml('xl/worksheets/sheet1.xml');
    const rels = xml('xl/worksheets/_rels/sheet1.xml.rels');
    for (const id of ['rId-bill-header', 'rId-bill-screen']) {
      expect(sheet).toContain(`r:id="${id}"`);
      expect(rels).toContain(`Id="${id}"`);
    }
    // Excel refuses the file if these come in any other order.
    const order = ['<sheetPr>', '<dimension', '<sheetData>', '<printOptions', '<pageMargins', '<pageSetup ', '<headerFooter>', '<ignoredErrors>', '<drawing', '<legacyDrawingHF', '<picture'].map((t) => sheet.indexOf(t));
    expect(order.every((at, i) => at > (order[i - 1] ?? -1))).toBe(true);
    expect(files['xl/media/bill-print.png']).toBeDefined();
    expect(files['xl/media/bill-screen.png']).toBeDefined();
    expect(xml('[Content_Types].xml').match(/Extension="png"/g)).toHaveLength(1);
  });

  it('defines every formula the header picture refers to', async () => {
    const { xml } = await openWorkbook();
    const vml = xml('xl/drawings/billHeader.vml');
    const used = [...vml.match(/ path="([^"]+)"/)![1]!.matchAll(/@(\d+)/g)].map((m) => Number(m[1]));
    expect(Math.max(...used)).toBeLessThan(vml.match(/<v:f eqn=/g)!.length); // otherwise Excel crashes
  });

  it('repeats the table heading on every printed page', async () => {
    const { xml } = await openWorkbook();
    const workbook = xml('xl/workbook.xml');
    expect(workbook).toContain(`<definedName name="_xlnm.Print_Titles" localSheetId="0">'Bill'!$14:$14</definedName>`);
    expect(workbook.match(/<definedNames/g)).toHaveLength(1); // two of these and Excel won't open the file
    expect(xml('xl/worksheets/sheet1.xml')).toMatch(/<row r="14"[^>]*><c r="A14"/);
  });

  it('shows page numbers and never mentions money', async () => {
    const { xml } = await openWorkbook();
    expect(xml('xl/worksheets/sheet1.xml')).toContain('Page &amp;P of &amp;N');
    expect(xml('xl/sharedStrings.xml')).not.toMatch(/₹|\bRs\b|MRP|price|amount/i);
  });

  it('copes with an order that has no items left', async () => {
    await expect(openWorkbook(sampleBill(0))).resolves.toBeDefined();
  });

  it('names columns past Z', () => {
    expect([0, 25, 26, 51, 52].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA']);
  });
});
