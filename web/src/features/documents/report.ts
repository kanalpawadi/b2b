import type { MasterRow, PendingRow, StockMove, StockRow } from '../../lib/officeQueries';
import { compareSizes } from '../../lib/sizes';
import { MOVE_LABEL, STATE_LABEL } from '../../lib/stock';
import { fileSafe } from './save';

// The office's lists as documents. Each is a heading, one table and its
// totals, taken from the rows on screen so the file always matches the page.

export type Value = string | number | Date | null;

export interface Column {
  label: string;
  /** Width on paper, in px (a page has 714 to share); one column leaves it out and takes the rest. */
  px?: number;
  /** Width in Excel, in characters. */
  chars: number;
  align?: 'left' | 'center' | 'right';
  strong?: boolean;
  /** Added up in the last row. */
  sum?: boolean;
  /** A date without its time. */
  dayOnly?: boolean;
  /** Excel only: a second heading line under the first. */
  under?: string;
}

export interface Report {
  kicker: string;
  title: string;
  /** What the list covers: filters, counts. */
  facts: string[];
  columns: Column[];
  rows: Value[][];
  /** Without the extension. */
  fileName: string;
  /** The Excel tab. */
  tab: string;
}

export const reportTotals = (r: Report) => r.columns.map((c, i) => (c.sum ? r.rows.reduce((s, row) => s + (typeof row[i] === 'number' ? row[i] : 0), 0) : null));

const number = (label: string, px: number, sum = true, strong = false): Column => ({ label, px, chars: Math.max(10, label.length + 3), align: 'right', sum, strong });
const day = (now: Date) => now.toLocaleDateString('en-CA'); // YYYY-MM-DD, so files sort by date

export function stockReport(rows: StockRow[], title: string, facts: string[], now = new Date()): Report {
  return {
    kicker: 'STOCK LIST', title, facts, tab: 'Stock', fileName: `MSC-Stock-${fileSafe(title)}-${day(now)}`,
    columns: [
      { label: 'Company', px: 104, chars: 20, strong: true }, { label: 'Product', chars: 34, strong: true }, { label: 'Category', px: 84, chars: 16 }, { label: 'Size', px: 54, chars: 10, align: 'center', strong: true },
      number('On shelf', 54), number('Set aside', 54), number('Free', 48, true, true), number('Pending', 56), { label: 'Status', px: 78, chars: 14 },
    ],
    rows: rows.map((r) => [r.company_name, r.product_name, r.trade_name, r.size, r.on_shelf, r.set_aside, r.free, r.pending, STATE_LABEL[r.state]]),
  };
}

export function movesReport(moves: StockMove[], product: string, facts: string[], now = new Date()): Report {
  return {
    kicker: 'STOCK HISTORY', title: product, facts, tab: 'History', fileName: `MSC-Stock-History-${fileSafe(product)}-${day(now)}`,
    columns: [
      { label: 'Date', px: 96, chars: 19 }, { label: 'Size', px: 46, chars: 10, align: 'center', strong: true }, { label: 'What', px: 92, chars: 17, strong: true }, number('Shelf change', 54, false), number('Aside change', 54, false),
      number('On shelf', 48, false, true), number('Set aside', 48, false), { label: 'Order', px: 48, chars: 10 }, { label: 'Reason', chars: 34 }, { label: 'By', px: 84, chars: 18 },
    ],
    rows: moves.map((m) => [new Date(m.created_at), m.size, MOVE_LABEL[m.kind], m.shelf_change, m.aside_change, m.on_shelf, m.set_aside, m.order_number ? `#${m.order_number}` : null, m.reason, m.actor_name]),
  };
}

export function pendingReport(rows: PendingRow[], title: string, facts: string[], now = new Date()): Report {
  return {
    kicker: 'PENDING LIST', title, facts, tab: 'Pending list', fileName: `MSC-Pending-List-${day(now)}`,
    columns: [
      { label: 'Since', px: 50, chars: 19, dayOnly: true }, { label: 'Shop', px: 104, chars: 26, strong: true }, { label: 'Order', px: 48, chars: 10 }, { label: 'Company', px: 82, chars: 20 }, { label: 'Product', chars: 32, strong: true },
      { label: 'Size', px: 46, chars: 10, align: 'center', strong: true }, number('Ordered', 52), number('Sent', 40), number('Pending', 54, true, true), { label: 'Note', px: 84, chars: 26 },
    ],
    rows: rows.map((r) => [new Date(r.created_at), r.shop_name, r.order_number ? `#${r.order_number}` : r.source === 'office' ? 'Office' : 'By hand', r.company_name, r.product_name, r.size, r.ordered, r.sent, r.pending, [r.hold ? 'On hold' : null, r.note].filter(Boolean).join('. ') || null]),
  };
}

/** The office's own sheet: a number size and its letter share a column. */
const SIZE_COLUMNS: [string, string][] = [['28', ''], ['30', 'S'], ['32', 'M'], ['34', 'L'], ['36', 'XL'], ['38', '2XL'], ['40', '3XL'], ['42', '4XL'], ['44', '5XL'], ['46', '6XL']];
const SAME_SIZE: Record<string, string> = { XXL: '2XL', XXXL: '3XL' };

/** The column a size belongs in: one of the sheet's own, or the size itself when the sheet has none for it. */
function sizeColumn(size: string): string {
  const k = size.replace(/\s+/g, '').toUpperCase();
  const s = SAME_SIZE[k] ?? k;
  return SIZE_COLUMNS.find(([n, letter]) => n === s || letter === s)?.[0] ?? size.trim();
}

interface GridRow { company_name: string; product_id: string; product_name: string; trade_name: string; size: string; pending: number }

/** The office's Excel layout: one line per product (and per `split`), its packs under their sizes. */
function sizeSheet<T extends GridRow>(rows: T[], colours: Map<string, string[]>, split: (r: T) => string, sort: (a: T, b: T) => number, tail: { column: Column; value: (r: T) => Value }[]): Pick<Report, 'columns' | 'rows'> {
  const lines = new Map<string, { row: T; packs: Map<string, number> }>();
  const extra = new Set<string>();
  for (const r of rows) {
    const key = `${split(r)}|${r.product_id}`;
    const line = lines.get(key) ?? { row: r, packs: new Map<string, number>() };
    const col = sizeColumn(r.size);
    if (!SIZE_COLUMNS.some(([n]) => n === col)) extra.add(col);
    line.packs.set(col, (line.packs.get(col) ?? 0) + r.pending);
    lines.set(key, line);
  }
  // Sizes the sheet has no column for (80, 85, Free size…) follow its own, so no pending pack is left out.
  const sizes: [string, string][] = [...SIZE_COLUMNS, ...[...extra].sort(compareSizes).map((s): [string, string] => [s, ''])];
  const sorted = [...lines.values()].sort((a, b) => a.row.company_name.localeCompare(b.row.company_name) || a.row.product_name.localeCompare(b.row.product_name)
    || a.row.product_id.localeCompare(b.row.product_id) || sort(a.row, b.row));
  return {
    columns: [
      { label: 'Company', chars: 20, strong: true }, { label: 'Product', chars: 30, strong: true }, { label: 'Category', chars: 16 }, { label: 'Color', chars: 22 },
      ...sizes.map(([label, under]): Column => ({ label, under, chars: Math.max(7, label.length + 2), align: 'center', sum: true, strong: true })),
      ...tail.map((t) => t.column),
    ],
    rows: sorted.map(({ row: r, packs }) => [r.company_name, r.product_name, r.trade_name, colours.get(r.product_id)?.join(', ') || null,
      ...sizes.map(([s]) => packs.get(s) ?? null), ...tail.map((t) => t.value(r))]),
  };
}

/** Excel's pending list: a line for each product in each shop's order. */
export function pendingSheet(rows: PendingRow[], colours: Map<string, string[]>, title: string, facts: string[], now = new Date()): Report {
  return {
    ...pendingReport([], title, [...facts, 'Quantities are packs'], now),
    ...sizeSheet(rows, colours,
      (r) => r.order_id ?? `${r.source}|${r.retailer_id ?? r.shop_name.trim().toLowerCase()}|${day(new Date(r.created_at))}`,
      (a, b) => a.created_at.localeCompare(b.created_at) || a.shop_name.localeCompare(b.shop_name),
      [{ column: { label: 'Retailer name', chars: 26, strong: true }, value: (r) => r.shop_name }, { column: { label: 'Date', chars: 13, align: 'center', dayOnly: true }, value: (r) => new Date(r.created_at) }]),
  };
}

/** Excel's master list: a line for each product, all shops together. */
export function masterSheet(rows: MasterRow[], colours: Map<string, string[]>, title: string, facts: string[], now = new Date()): Report {
  return { ...masterReport([], title, [...facts, 'Quantities are packs'], now), ...sizeSheet(rows, colours, () => '', () => 0, []) };
}

export function masterReport(rows: MasterRow[], title: string, facts: string[], now = new Date()): Report {
  return {
    kicker: 'MASTER LIST', title, facts, tab: 'Master list', fileName: `MSC-Master-List-${title === 'All companies' ? '' : `${fileSafe(title)}-`}${day(now)}`,
    columns: [
      { label: 'Company', px: 116, chars: 22, strong: true }, { label: 'Product', chars: 36, strong: true }, { label: 'Category', px: 90, chars: 18 }, { label: 'Size', px: 60, chars: 10, align: 'center', strong: true },
      number('Pack of', 52, false), number('Shops', 52, false), number('Packs', 60, true, true), number('Pieces', 64),
    ],
    rows: rows.map((r) => [r.company_name, r.product_name, r.trade_name, r.size, r.pieces, r.shops, r.pending, r.pending_pieces]),
  };
}
