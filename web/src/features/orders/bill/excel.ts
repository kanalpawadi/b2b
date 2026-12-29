import type { Cell, Row } from 'write-excel-file/universal-single-thread';
import { dateOnly, displayPhone, timeOnly } from '../../../lib/format';
import { BRAND } from '../../../components/Brand';
import { COLOURS as C } from '../../documents/colours';
import { columnName, count, downloadWorkbook, gap, heading, letterhead, LINE, text, TOTAL, wide, workbook, type SheetImages, type Workbook } from '../../documents/workbook';
import { billTotals, orderedSizes, ordinal, type BillData } from './data';

const FIXED = ['Sr', 'Company', 'Trade name', 'Category'];
const WIDTHS = [6, 20, 32, 18];
const SIZE_WIDTH = 8;
const TOTAL_WIDTHS = [10, 12];
const TONES = { open: '#7a4d0b', done: C.leaf, stopped: C.madder };

function billSheet({ doc, party, rows, history }: BillData): Workbook {
  const sizes = orderedSizes(rows);
  const sum = billTotals(rows);
  const widths = [...WIDTHS, ...sizes.map(() => SIZE_WIDTH), ...TOTAL_WIDTHS];
  const cols = widths.length;
  const left = FIXED.length;
  const right = cols - left;
  const caps = { fontSize: 9, fontWeight: 'bold', textColor: C.magenta } as const;

  const sheet: Row[] = letterhead(widths, [doc.kicker, doc.title, `${dateOnly(doc.at)} · ${timeOnly(doc.at)}`], doc.status && { label: doc.status.label, colour: TONES[doc.status.tone] });

  // Party on the left, their orders so far on the right.
  const both = (l: Cell, r: Cell) => sheet.push([...wide(l as never, left), ...wide({ ...(r as object), align: 'right' } as never, right)]);
  both(text('PARTY', caps), text('THIS PARTY’S ORDERS', caps));
  both(text(party.name, { fontFamily: 'Georgia', fontSize: 15, fontWeight: 'bold', height: 24 }),
    text(!history ? 'No account on the app' : history.position ? `${ordinal(history.position)} order` : '', { fontWeight: 'bold' }));
  const details = [party.person, party.address, party.phone && `Mobile: ${displayPhone(party.phone)}`, party.gst && `GSTIN: ${party.gst}`].filter((x): x is string => Boolean(x));
  const facts = history ? [`Orders: ${history.total}`, `Completed: ${history.completed}`, `Packs so far: ${history.packs}`] : [];
  for (let i = 0; i < Math.max(details.length, facts.length); i++) both(text(details[i], { textColor: C.soft }), text(facts[i], { textColor: C.soft }));
  sheet.push(gap(8));

  // Items.
  sheet.push([heading('Sr', 'center'), ...FIXED.slice(1).map((h) => heading(h)), ...sizes.map((s) => heading(s, 'center')), heading('Packs', 'right'), heading('Total qty', 'right')]);
  const headingRow = sheet.length;

  rows.forEach((r, i) => {
    const sheetRow = sheet.length + 1;
    const first = columnName(left);
    const lastSize = columnName(left + sizes.length - 1);
    sheet.push([
      count(i + 1, { align: 'center', textColor: C.mute, height: 21 }),
      text(r.company, { ...LINE, fontWeight: 'bold' }),
      text(r.name, { ...LINE, fontWeight: 'bold', wrap: true }),
      text(r.trade, { ...LINE, textColor: C.soft }),
      ...sizes.map((s) => count(r.qty[s] || undefined, { align: 'center' })),
      count(r.packs, { fontWeight: 'bold' }),
      count(r.pieces, { fontWeight: 'bold', ...(sizes.length ? { formula: `SUM(${first}${sheetRow}:${lastSize}${sheetRow})` } : {}) }),
    ]);
  });
  const lastRow = sheet.length;

  const totalOf = (col: number, value: number, align: 'center' | 'right') =>
    count(value, { ...TOTAL, align, ...(rows.length ? { formula: `SUM(${columnName(col)}${headingRow + 1}:${columnName(col)}${lastRow})` } : {}) });
  sheet.push([
    ...wide(text('TOTAL', { ...LINE, ...TOTAL, align: 'right', height: 24 }), left),
    ...sizes.map((s, i) => totalOf(left + i, rows.reduce((n, r) => n + (r.qty[s] ?? 0), 0), 'center')),
    totalOf(cols - 2, sum.packs, 'right'),
    totalOf(cols - 1, sum.pieces, 'right'),
  ]);

  sheet.push(gap(10));
  for (const n of doc.notes) sheet.push(wide(text(`${n.label}: ${n.text}`, { wrap: true, height: 32, textColor: n.bad ? C.madder : C.soft, ...(n.bad ? { fontWeight: 'bold' } : {}) }), cols));
  sheet.push(gap(34));
  const sign = { fontSize: 10, textColor: C.soft, topBorderStyle: 'thin', topBorderColor: C.mute } as const;
  sheet.push([...wide(text('Receiver’s signature', sign), 3), null, ...wide(text(`for ${BRAND.name}`, { ...sign, align: 'right' }), right)]);

  return { name: 'Bill', footer: doc.footer, rows: sheet, headingRow, widths };
}

export const billWorkbook = (data: BillData, images: SheetImages) => workbook(billSheet(data), images);
export const downloadBillExcel = (data: BillData) => downloadWorkbook(billSheet(data), data.doc.fileName);
