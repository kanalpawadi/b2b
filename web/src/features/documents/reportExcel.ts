import type { Cell, CellObject, Row } from 'write-excel-file/universal-single-thread';
import { dateOnly, timeOnly } from '../../lib/format';
import { COLOURS as C } from './colours';
import { reportTotals, type Report } from './report';
import { columnName, count, downloadWorkbook, gap, heading, letterhead, LINE, text, TOTAL, wide, workbook, type SheetImages, type Workbook } from './workbook';

/** Excel dates have no time zone, so keep what the clock on the wall says. */
const wallClock = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000);

function reportSheet(r: Report, now = new Date()): Workbook {
  const widths = r.columns.map((c) => c.chars);
  const cols = widths.length;
  const at = now.toISOString();
  const rows: Row[] = letterhead(widths, [r.kicker, r.title, `${dateOnly(at)} · ${timeOnly(at)}`], null);
  if (r.facts.length) rows.push(wide(text(r.facts.join('  ·  '), { textColor: C.soft, height: 20 }), cols), gap(6));

  rows.push(r.columns.map((c) => heading(c.label, c.align)));
  const headingRows = r.columns.some((c) => c.under) ? 2 : 1;
  if (headingRows === 2) rows.push(r.columns.map((c) => heading(c.under ?? '', c.align)));
  const headingRow = rows.length;
  for (const row of r.rows) {
    rows.push(row.map((v, i): Cell => {
      const c = r.columns[i]!;
      const style = { ...LINE, align: c.align ?? 'left', textColor: c.strong ? C.ink : C.soft, ...(c.strong ? { fontWeight: 'bold' } : {}) };
      if (typeof v === 'number') return count(v, style);
      if (v instanceof Date && c.dayOnly) return { value: new Date(Date.UTC(v.getFullYear(), v.getMonth(), v.getDate())), type: Date, format: 'dd/mm/yyyy', ...style } as CellObject;
      if (v instanceof Date) return { value: wallClock(v), type: Date, format: 'd mmm yyyy h:mm AM/PM', ...style } as CellObject;
      return text(v, { ...style, wrap: c.chars > 20, ...(style.align === 'left' && i > 0 ? { indent: 1 } : {}) });
    }));
  }
  const lastRow = rows.length;

  const sums = reportTotals(r);
  const first = sums.findIndex((s) => s !== null);
  if (first > 0) {
    rows.push([
      ...wide(text(`TOTAL · ${r.rows.length} ROW${r.rows.length === 1 ? '' : 'S'}`, { ...LINE, ...TOTAL, align: 'right', height: 24 }), first),
      ...sums.slice(first).map((s, i): Cell => {
        if (s === null) return text('', { ...LINE, ...TOTAL });
        const col = columnName(first + i);
        // Follows Excel's filter: hide some rows and the total covers the rest.
        return count(s, { ...TOTAL, align: r.columns[first + i]!.align ?? 'right', ...(r.rows.length ? { formula: `SUBTOTAL(109,${col}${headingRow + 1}:${col}${lastRow})` } : {}) });
      }),
    ]);
  }
  return { name: r.tab, footer: r.title, rows, widths, headingRow, headingRows, filterTo: r.rows.length ? lastRow : undefined };
}

export const reportWorkbook = (r: Report, images: SheetImages) => workbook(reportSheet(r), images);
export const downloadReportExcel = (r: Report) => downloadWorkbook(reportSheet(r), r.fileName);
