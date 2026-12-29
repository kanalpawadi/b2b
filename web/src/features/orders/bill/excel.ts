// The single-thread build: the site's security policy blocks background workers.
import writeExcelFile, { type Cell, type CellObject, type Feature, type FileContent, type Row } from 'write-excel-file/universal-single-thread';
import { dateOnly, displayPhone, timeOnly } from '../../../lib/format';
import { BRAND, MSC_LOGO } from '../../../components/Brand';
import { BILL_COLOURS as C, billFileName, billTotals, orderedSizes, ordinal, partyAddress, partyName, STATUS_LABEL, type BillData } from './data';

/** The three pictures a bill uses, as PNG files. */
export interface BillImages {
  /** The logo at the top of the sheet. */
  logo: FileContent;
  /** Sheet background: large, faint, behind the cells on screen. Excel never prints this one. */
  screen: FileContent;
  /** The same logo for paper, in the page header so it prints behind every page. */
  print: FileContent;
}

const FIXED = ['Sr', 'Company', 'Trade name', 'Category'];
const WIDTHS = [6, 20, 32, 18];
const SIZE_WIDTH = 8;
const TOTAL_WIDTHS = [10, 12];

/** 0 → A, 25 → Z, 26 → AA. */
export function columnName(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : columnName(Math.floor(i / 26) - 1) + columnName(i % 26);
}

/** Approximate width of the bill on screen, so the background logo can sit in its middle. */
export function sheetWidthPx(data: BillData): number {
  return [...WIDTHS, ...orderedSizes(data.rows).map(() => SIZE_WIDTH), ...TOTAL_WIDTHS].reduce((s, w) => s + w * 7 + 5, 0);
}

function billCells(data: BillData) {
  const { order: o, rows, buyer, history } = data;
  const sizes = orderedSizes(rows);
  const sum = billTotals(rows);
  const cols = FIXED.length + sizes.length + TOTAL_WIDTHS.length;
  const left = FIXED.length;
  const right = cols - left;

  /** A cell stretched over `span` columns; the library wants the covered cells spelled out. */
  const wide = (c: CellObject, span: number): Row => [{ ...c, columnSpan: span }, ...Array<Cell>(span - 1).fill(null)];
  const text = (value: string | null | undefined, style: Partial<CellObject> = {}): CellObject => ({ value: value ?? '', type: String, textColor: C.ink, alignVertical: 'center', ...style } as CellObject);
  const caps = { fontSize: 9, fontWeight: 'bold' } as const;

  const sheet: Row[] = [];
  // Letterhead. The logo picture sits over the first two columns.
  const head = (l: CellObject, r: CellObject, height: number) => sheet.push([{ value: '', type: String, height }, null, ...wide(l, 2), ...wide({ ...r, align: 'right' } as CellObject, right)]);
  head(text(BRAND.name, { fontFamily: 'Georgia', fontSize: 17, fontWeight: 'bold', textColor: C.indigo }), text('ORDER BILL', { fontSize: 11, fontWeight: 'bold', textColor: C.magenta }), 30);
  head(text('Ladies’ & gents’ innerwear and nightwear', { textColor: C.soft }), text(`#${o.order_number}`, { fontFamily: 'Georgia', fontSize: 18, fontWeight: 'bold', textColor: C.indigo }), 26);
  head(text('Wholesale distributor · since 2000', { fontSize: 10, textColor: C.mute }), text(`${dateOnly(o.created_at)} · ${timeOnly(o.created_at)}`, { textColor: C.soft }), 18);
  head(text(''), text(STATUS_LABEL[o.status], { fontWeight: 'bold', textColor: o.status === 'completed' ? C.leaf : o.status === 'cancelled' ? C.madder : '#7a4d0b' }), 18);
  sheet.push(wide({ value: '', type: String, height: 5, backgroundColor: C.magenta }, cols));
  sheet.push([{ value: '', type: String, height: 8 }]);

  // Party on the left, their orders so far on the right.
  const both = (l: CellObject, r: CellObject) => sheet.push([...wide(l, left), ...wide({ ...r, align: 'right' } as CellObject, right)]);
  both(text('PARTY', { ...caps, textColor: C.magenta }), text('THIS PARTY’S ORDERS', { ...caps, textColor: C.magenta }));
  both(text(partyName(data), { fontFamily: 'Georgia', fontSize: 15, fontWeight: 'bold', height: 24 }),
    text(history ? `${ordinal(history.position)} order` : 'Account since removed', { fontWeight: 'bold' }));
  const details = [
    buyer?.full_name ?? o.retailer_name,
    partyAddress(data),
    buyer?.phone ?? o.retailer_phone ? `Mobile: ${displayPhone(buyer?.phone ?? o.retailer_phone)}` : null,
    buyer?.gst_number ? `GSTIN: ${buyer.gst_number}` : null,
  ].filter((x): x is string => Boolean(x));
  const facts = history ? [`Orders: ${history.total}`, `Completed: ${history.completed}`, `Packs so far: ${history.packs}`] : [];
  for (let i = 0; i < Math.max(details.length, facts.length); i++) both(text(details[i], { textColor: C.soft }), text(facts[i], { textColor: C.soft }));
  sheet.push([{ value: '', type: String, height: 8 }]);

  // Items.
  const th = (value: string, align: 'left' | 'center' | 'right' = 'left') => text(value, { align, height: 24, fontWeight: 'bold', textColor: '#ffffff', backgroundColor: C.indigo, borderStyle: 'thin', borderColor: C.indigo } as Partial<CellObject>);
  sheet.push([th('Sr', 'center'), ...FIXED.slice(1).map((h) => th(h)), ...sizes.map((s) => th(s, 'center')), th('Packs', 'right'), th('Total qty', 'right')]);
  const headingRow = sheet.length;

  // No fill on these: a filled cell would hide the logo behind it.
  const line = { borderStyle: 'thin', borderColor: C.grid, alignVertical: 'center' } as const;
  const count = (value: number | undefined, style: object = {}): Cell => ({ value, type: Number, format: '#,##0', align: 'right', textColor: C.ink, ...line, ...style } as CellObject);
  rows.forEach((r, i) => {
    const sheetRow = sheet.length + 1;
    const first = columnName(left);
    const lastSize = columnName(left + sizes.length - 1);
    sheet.push([
      count(i + 1, { align: 'center', textColor: C.mute, height: 21 }),
      text(r.company, { ...line, fontWeight: 'bold' }),
      text(r.name, { ...line, fontWeight: 'bold', wrap: true }),
      text(r.trade, { ...line, textColor: C.soft }),
      ...sizes.map((s) => count(r.qty[s] || undefined, { align: 'center' })),
      count(r.packs, { fontWeight: 'bold' }),
      count(r.pieces, { fontWeight: 'bold', ...(sizes.length ? { formula: `SUM(${first}${sheetRow}:${lastSize}${sheetRow})` } : {}) }),
    ]);
  });
  const lastRow = sheet.length;

  const totalStyle = { fontWeight: 'bold', backgroundColor: '#f8e7c8', topBorderStyle: 'medium', topBorderColor: C.indigo } as const;
  const totalOf = (col: number, value: number, align: 'center' | 'right') =>
    count(value, { ...totalStyle, align, ...(rows.length ? { formula: `SUM(${columnName(col)}${headingRow + 1}:${columnName(col)}${lastRow})` } : {}) });
  sheet.push([
    ...wide(text('TOTAL', { ...line, ...totalStyle, align: 'right', height: 24 } as Partial<CellObject>), left),
    ...sizes.map((s, i) => totalOf(left + i, rows.reduce((n, r) => n + (r.qty[s] ?? 0), 0), 'center')),
    totalOf(cols - 2, sum.packs, 'right'),
    totalOf(cols - 1, sum.pieces, 'right'),
  ]);

  sheet.push([{ value: '', type: String, height: 10 }]);
  if (o.note) sheet.push(wide(text(`Note from the shop: ${o.note}`, { wrap: true, textColor: C.soft, height: 32 }), cols));
  if (o.cancel_reason) sheet.push(wide(text(`Cancelled: ${o.cancel_reason}`, { wrap: true, fontWeight: 'bold', textColor: C.madder, height: 32 }), cols));
  sheet.push([{ value: '', type: String, height: 34 }]);
  const sign = { fontSize: 10, textColor: C.soft, topBorderStyle: 'thin', topBorderColor: C.mute } as const;
  sheet.push([...wide(text('Receiver’s signature', sign), 3), null, ...wide(text(`for ${BRAND.name}`, { ...sign, align: 'right' }), right)]);

  return { sheet, headingRow, columns: [...WIDTHS, ...sizes.map(() => SIZE_WIDTH), ...TOTAL_WIDTHS].map((width) => ({ width })) };
}

/** The picture shape's path below is written in terms of these. Leave one out and Excel crashes on opening. */
const PICTURE_FORMULAS = [
  'if lineDrawn pixelLineWidth 0', 'sum @0 1 0', 'sum 0 0 @1', 'prod @2 1 2', 'prod @3 21600 pixelWidth', 'prod @3 21600 pixelHeight',
  'sum @0 0 1', 'prod @6 1 2', 'prod @7 21600 pixelWidth', 'sum @8 21600 0', 'prod @7 21600 pixelHeight', 'sum @10 21600 0',
].map((eqn) => `<v:f eqn="${eqn}"/>`).join('');

/**
 * Puts the logo behind the cells. Excel's sheet background shows on screen but
 * isn't printed, and a header picture prints on every page but doesn't show on
 * screen, so a bill carries both. Also fits the sheet to the paper's width and
 * repeats the table heading on each printed page.
 */
function logoBehind(images: BillImages, orderNumber: number, headingRow: number): Feature<FileContent | string> {
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const footer = `&amp;L&amp;8${BRAND.name} · Order #${orderNumber}&amp;R&amp;8Page &amp;P of &amp;N`;
  const vml = `<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<o:shapelayout v:ext="edit"><o:idmap v:ext="edit" data="1"/></o:shapelayout>
<v:shapetype id="_x0000_t75" coordsize="21600,21600" o:spt="75" o:preferrelative="t" path="m@4@5l@4@11@9@11@9@5xe" filled="f" stroked="f"><v:stroke joinstyle="miter"/><v:formulas>${PICTURE_FORMULAS}</v:formulas><v:path o:extrusionok="f" gradientshapeok="t" o:connecttype="rect"/><o:lock v:ext="edit" aspectratio="t"/></v:shapetype>
<v:shape id="CH" o:spid="_x0000_s1025" type="#_x0000_t75" style="position:absolute;margin-left:0;margin-top:0;width:456pt;height:474pt;z-index:1"><v:imagedata o:relid="rId1" o:title="MSC"/><o:lock v:ext="edit" rotation="t"/></v:shape></xml>`;

  return {
    files: {
      transform: {
        '[Content_Types].xml': { insert: () => '<Default Extension="vml" ContentType="application/vnd.openxmlformats-officedocument.vmlDrawing"/>' },
        'xl/workbook.xml': {
          // The library always writes an empty list of names; a second list makes Excel reject the file.
          // (A function, because "$1" means something in a replacement string.)
          transform: (xml) => xml.replace('<definedNames/>', () => `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'Bill'!$${headingRow}:$${headingRow}</definedName></definedNames>`),
        },
        'xl/worksheets/_rels/sheet{id}.xml.rels': {
          insert: () => `<Relationship Id="rId-bill-header" Type="${REL}/vmlDrawing" Target="../drawings/billHeader.vml"/>`
            + `<Relationship Id="rId-bill-screen" Type="${REL}/image" Target="../media/bill-screen.png"/>`,
        },
        'xl/worksheets/sheet{id}.xml': {
          // The order of these elements is fixed by the file format.
          transform: (xml) => xml
            .replace('<dimension', '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension')
            .replace(/<pageMargins[^>]*\/>/, '<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.8" footer="0.3"/>')
            .replace(/<pageSetup[^>]*\/>/, `<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/><headerFooter><oddHeader>&amp;C&amp;G</oddHeader><oddFooter>${footer}</oddFooter></headerFooter>`
              // Sizes like 80 and 85 are names, not numbers: no green warning corners on them.
              + `<ignoredErrors><ignoredError sqref="A${headingRow}:XFD${headingRow}" numberStoredAsText="1"/></ignoredErrors>`)
            .replace('</worksheet>', '<legacyDrawingHF r:id="rId-bill-header"/><picture r:id="rId-bill-screen"/></worksheet>'),
        },
      },
      write: {
        files: () => ({
          'xl/drawings/billHeader.vml': vml,
          'xl/drawings/_rels/billHeader.vml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/image" Target="../media/bill-print.png"/></Relationships>`,
          'xl/media/bill-print.png': images.print,
          'xl/media/bill-screen.png': images.screen,
        }),
      },
    },
  };
}

export function billWorkbook(data: BillData, images: BillImages) {
  const { sheet, headingRow, columns } = billCells(data);
  return writeExcelFile(sheet, {
    sheet: 'Bill',
    columns,
    orientation: 'landscape',
    showGridLines: false,
    images: [{ content: images.logo, contentType: 'image/png', width: 104, height: 108, dpi: 96, anchor: { row: 1, column: 1 }, offsetX: 14, offsetY: 6, title: 'MSC logo', description: `${BRAND.name} logo` }],
  }, { fontFamily: 'Calibri', fontSize: 11, features: [logoBehind(images, data.order.order_number, headingRow)] });
}

async function logoImages(data: BillData): Promise<BillImages> {
  const logo = await (await fetch(MSC_LOGO)).blob();
  const bitmap = await createImageBitmap(logo);
  const draw = (w: number, h: number, x: number, y: number, logoH: number): ArrayBuffer => {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    g.globalAlpha = 0.1;
    const logoW = logoH * (bitmap.width / bitmap.height);
    g.drawImage(bitmap, x - logoW / 2, y - logoH / 2, logoW, logoH);
    // Not toBlob(): it waits for the page to be idle, which can take seconds while something is animating.
    const base64 = canvas.toDataURL('image/png').split(',')[1]!;
    return Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0)).buffer;
  };
  const width = sheetWidthPx(data);
  return {
    logo,
    // Excel repeats this picture across the sheet: make it wide enough to show one logo at a time.
    screen: draw(Math.max(width, 2000), 960, width / 2, 460, 520),
    print: draw(912, 948, 456, 474, 948),
  };
}

export async function downloadBillExcel(data: BillData) {
  const blob = await billWorkbook(data, await logoImages(data)).toBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = billFileName(data.order.order_number, 'xlsx');
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
