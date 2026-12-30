// The single-thread build: the site's security policy blocks background workers.
import writeExcelFile, { type Cell, type CellObject, type Feature, type FileContent, type Row } from 'write-excel-file/universal-single-thread';
import { BRAND, MSC_LOGO } from '../../components/Brand';
import { COLOURS as C } from './colours';
import { saveBlob } from './save';

// What every Excel file the office downloads has in common: the letterhead,
// the logo behind the cells, and how it prints.

/** The three pictures a workbook uses, as PNG files. */
export interface SheetImages {
  /** The logo at the top of the sheet. */
  logo: FileContent;
  /** Sheet background: large, faint, behind the cells on screen. Excel never prints this one. */
  screen: FileContent;
  /** The same logo for paper, in the page header so it prints behind every page. */
  print: FileContent;
}

/** 0 → A, 25 → Z, 26 → AA. */
export function columnName(i: number): string {
  return i < 26 ? String.fromCharCode(65 + i) : columnName(Math.floor(i / 26) - 1) + columnName(i % 26);
}

/** Approximate width of a sheet on screen, so the background logo can sit in its middle. */
export const sheetWidthPx = (widths: number[]) => widths.reduce((s, w) => s + w * 7 + 5, 0);

/** A cell stretched over `span` columns; the library wants the covered cells spelled out. */
export const wide = (c: CellObject, span: number): Row => [{ ...c, columnSpan: span }, ...Array<Cell>(span - 1).fill(null)];
export const text = (value: string | null | undefined, style: object = {}): CellObject => ({ value: value ?? '', type: String, textColor: C.ink, alignVertical: 'center', ...style } as CellObject);
export const gap = (height: number): Row => [{ value: '', type: String, height } as CellObject];
/** Borders for a table cell. No fill: a filled cell would hide the logo behind it. */
export const LINE = { borderStyle: 'thin', borderColor: C.grid, alignVertical: 'center' } as const;
export const count = (value: number | undefined, style: object = {}): Cell => ({ value, type: Number, format: '#,##0', align: 'right', textColor: C.ink, ...LINE, ...style } as CellObject);
export const heading = (value: string, align: 'left' | 'center' | 'right' = 'left') => text(value, { align, height: 24, fontWeight: 'bold', textColor: '#ffffff', backgroundColor: C.indigo, borderStyle: 'thin', borderColor: C.indigo });
export const TOTAL = { fontWeight: 'bold', backgroundColor: '#f8e7c8', topBorderStyle: 'medium', topBorderColor: C.indigo } as const;

/** The top rows: who we are on the left, what this is on the right. The logo picture sits over the first two columns. */
export function letterhead(widths: number[], right: [string, string, string], badge: { label: string; colour: string } | null): Row[] {
  const cols = widths.length;
  // Our name needs about 40 characters; the right half starts at the next column.
  let mid = 1;
  while (mid < cols - 3 && widths.slice(2, 2 + mid).reduce((s, w) => s + w, 0) < 40) mid++;
  const row = (l: CellObject, r: CellObject, height: number): Row => [{ value: '', type: String, height } as CellObject, null, ...wide(l, mid), ...wide({ ...r, align: 'right' } as CellObject, cols - 2 - mid)];
  return [
    row(text(BRAND.name, { fontFamily: 'Georgia', fontSize: 17, fontWeight: 'bold', textColor: C.indigo }), text(right[0], { fontSize: 11, fontWeight: 'bold', textColor: C.magenta }), 30),
    row(text('Ladies’ & gents’ innerwear and nightwear', { textColor: C.soft }), text(right[1], { fontFamily: 'Georgia', fontSize: 18, fontWeight: 'bold', textColor: C.indigo }), 26),
    row(text('Wholesale distributor · since 2000', { fontSize: 10, textColor: C.mute }), text(right[2], { textColor: C.soft }), 18),
    row(text(''), text(badge?.label, { fontWeight: 'bold', textColor: badge?.colour ?? C.ink }), 18),
    wide({ value: '', type: String, height: 5, backgroundColor: C.magenta } as CellObject, cols),
    gap(8),
  ];
}

export interface Workbook {
  /** The tab's name. */
  name: string;
  /** Left side of the printed footer. */
  footer: string;
  rows: Row[];
  /** Column widths, in characters. */
  widths: number[];
  /** The table's heading row (from 1), repeated on each printed page. With two heading rows, the lower one. */
  headingRow: number;
  headingRows?: number;
  /** Adds Excel's filter arrows to the heading, down to this row. */
  filterTo?: number;
}

const xmlText = (s: string) => s.replace(/[<>&"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The picture shape's path below is written in terms of these. Leave one out and Excel crashes on opening. */
const PICTURE_FORMULAS = [
  'if lineDrawn pixelLineWidth 0', 'sum @0 1 0', 'sum 0 0 @1', 'prod @2 1 2', 'prod @3 21600 pixelWidth', 'prod @3 21600 pixelHeight',
  'sum @0 0 1', 'prod @6 1 2', 'prod @7 21600 pixelWidth', 'sum @8 21600 0', 'prod @7 21600 pixelHeight', 'sum @10 21600 0',
].map((eqn) => `<v:f eqn="${eqn}"/>`).join('');

/**
 * Puts the logo behind the cells. Excel's sheet background shows on screen but
 * isn't printed, and a header picture prints on every page but doesn't show on
 * screen, so a sheet carries both. Also fits the sheet to the paper's width and
 * repeats the table heading on each printed page.
 */
function logoBehind(images: SheetImages, { name, footer: label, headingRow, headingRows = 1, filterTo, widths }: Workbook): Feature<FileContent | string> {
  const firstHeading = headingRow - headingRows + 1;
  const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const footer = `&amp;L&amp;8${BRAND.name} · ${xmlText(label.replace(/&/g, '&&'))}&amp;R&amp;8Page &amp;P of &amp;N`;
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
          transform: (xml) => xml.replace('<definedNames/>', () => `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">'${name}'!$${firstHeading}:$${headingRow}</definedName></definedNames>`),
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
              + `<ignoredErrors><ignoredError sqref="A${firstHeading}:XFD${headingRow}" numberStoredAsText="1"/></ignoredErrors>`)
            .replace('</sheetData>', () => `</sheetData>${filterTo ? `<autoFilter ref="A${headingRow}:${columnName(widths.length - 1)}${filterTo}"/>` : ''}`)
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

export const workbook = (w: Workbook, images: SheetImages) => writeExcelFile(w.rows, {
  sheet: w.name,
  columns: w.widths.map((width) => ({ width })),
  orientation: 'landscape',
  showGridLines: false,
  images: [{ content: images.logo, contentType: 'image/png', width: 104, height: 108, dpi: 96, anchor: { row: 1, column: 1 }, offsetX: 14, offsetY: 6, title: 'MSC logo', description: `${BRAND.name} logo` }],
}, { fontFamily: 'Calibri', fontSize: 11, features: [logoBehind(images, w)] });

async function logoImages(widths: number[]): Promise<SheetImages> {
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
  const width = sheetWidthPx(widths);
  return {
    logo,
    // Excel repeats this picture across the sheet: make it wide enough to show one logo at a time.
    screen: draw(Math.max(width, 2000), 960, width / 2, 460, 520),
    print: draw(912, 948, 456, 474, 948),
  };
}

/** Builds the file and hands it to the browser as a download. */
export async function downloadWorkbook(w: Workbook, fileName: string) {
  saveBlob(await workbook(w, await logoImages(w.widths)).toBlob(), `${fileName}.xlsx`);
}
