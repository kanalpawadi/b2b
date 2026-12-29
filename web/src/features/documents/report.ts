import type { MasterRow, PendingRow, StockMove, StockRow } from '../../lib/officeQueries';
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
  /** On paper, a date without its time. */
  dayOnly?: boolean;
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
