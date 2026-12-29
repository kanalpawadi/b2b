import { describe, expect, it } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { billFileName, billRows, billTotals, orderedSizes } from './data';
import { billWorkbook, columnName } from './excel';
import { paginate } from './paginate';
import { sampleBill } from './sample';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer;
const images = { logo: png, screen: png, print: png };

async function openWorkbook(data = sampleBill()) {
  const files = unzipSync(new Uint8Array(await billWorkbook(data, images).toArrayBuffer()));
  return { files, xml: (path: string) => strFromU8(files[path]!) };
}

describe('bill rows', () => {
  it('puts every size of a design on one row and adds up the packs and pieces', () => {
    const { rows } = sampleBill(2);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ name: 'Cotton Rib Vest 1', trade: 'Vests', packs: 6, pieces: 36, qty: { '80': 6, '85': 12, '90': 18 } });
    expect(rows[0]!.sizes).toEqual(['80', '85', '90']); // 95 wasn't ordered
    expect(billTotals(rows)).toEqual({ packs: 12, pieces: 72 });
  });

  it('keeps a product that has since been deleted', () => {
    const items = sampleBill(1).order.items.map((i) => ({ ...i, product_id: null }));
    const rows = billRows(items, new Map());
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ trade: null, pieces: 36 });
  });

  it('lists the ordered sizes smallest first', () => {
    expect(orderedSizes(sampleBill(2).rows)).toEqual(['S', 'M', 'L', '80', '85', '90']);
  });

  it('names the file after the order', () => {
    expect(billFileName(1042, 'xlsx')).toBe('MSC-Bill-1042.xlsx');
  });
});

describe('splitting a bill into pages', () => {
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
