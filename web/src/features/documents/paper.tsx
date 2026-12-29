import type { CSSProperties, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { BRAND, MSC_LOGO } from '../../components/Brand';
import { COLOURS as C } from './colours';
import { paginate, type PageSlice } from './paginate';

// Every PDF the office downloads. Each is laid out as plain HTML with inline
// styles (so it looks the same whatever the app's CSS does), one element per
// A4 page, rendered off-screen, photographed with html2canvas and placed on
// the pages by jsPDF. Both libraries load only when something is downloaded.

const A4_W = 794; // CSS px at 96 dpi
const A4_H = Math.round(A4_W * (297 / 210));
const MARGIN = 40;
const FOOTER = 34;
/** What's left on a page for the document itself. */
const ROOM = A4_H - MARGIN * 2 - FOOTER;
/** Longer than this takes minutes and makes a huge file. Excel has no such limit. */
const MAX_PAGES = 60;

export const display = '"Fraunces Variable", Georgia, serif';
const sans = '"Manrope Variable", system-ui, sans-serif';
export const caps: CSSProperties = { fontSize: 10, letterSpacing: '0.14em', fontWeight: 700 };

const TONES = {
  open: { background: '#f8e7c8', color: '#7a4d0b' },
  done: { background: '#dbeadf', color: '#2c5f41' },
  stopped: { background: '#f3dcd4', color: C.madder },
};
export type Tone = keyof typeof TONES;

/** The top of the first page: who we are on the left, what this is on the right. */
export function Letterhead({ kicker, title, sub, badge }: { kicker: string; title: string; sub: string; badge?: { label: string; tone: Tone } | null }) {
  return (
    <>
      <div style={{ height: 7, borderRadius: 4, background: `linear-gradient(90deg, ${C.navy} 0 55%, ${C.magenta} 55% 85%, #4a4a4a 85%)` }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24, paddingTop: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexShrink: 0 }}>
          <img src={MSC_LOGO} alt="" style={{ height: 88, width: 'auto' }} />
          <div>
            <div style={{ fontFamily: display, fontSize: 27, fontWeight: 600, lineHeight: 1.1, color: C.indigo }}>{BRAND.name}</div>
            <div style={{ marginTop: 5, fontSize: 12.5, color: C.soft }}>Ladies’ &amp; gents’ innerwear and nightwear</div>
            <div style={{ fontSize: 11.5, color: C.mute }}>Wholesale distributor · since 2000</div>
          </div>
        </div>
        <div style={{ textAlign: 'right', minWidth: 0 }}>
          <div style={{ ...caps, fontSize: 11, letterSpacing: '0.2em', color: C.magenta }}>{kicker}</div>
          <div style={{ fontFamily: display, fontSize: title.length > 12 ? 22 : 32, fontWeight: 600, color: C.indigo, lineHeight: 1.1, marginTop: 4 }}>{title}</div>
          <div style={{ fontSize: 12, color: C.soft, marginTop: 4 }}>{sub}</div>
          {badge && <span style={{ display: 'inline-block', marginTop: 8, padding: '4px 11px', borderRadius: 999, fontSize: 11, fontWeight: 700, ...TONES[badge.tone] }}>{badge.label}</span>}
        </div>
      </div>
    </>
  );
}

export const cell: CSSProperties = { border: `1px solid ${C.grid}`, padding: '7px 6px', fontSize: 11.5, color: C.ink, verticalAlign: 'middle' };
export const th: CSSProperties = { ...cell, background: C.indigo, color: '#fff', borderColor: C.indigo, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', textAlign: 'left' };
// Tints are see-through so the logo behind the page still shows.
export const totalCell: CSSProperties = { ...cell, textAlign: 'right', fontWeight: 800, background: 'rgba(224,154,44,0.2)', borderTop: `2px solid ${C.indigo}` };
export const stripe = (i: number) => (i % 2 ? 'rgba(30,42,74,0.045)' : 'transparent');

const sheet: CSSProperties = { position: 'relative', width: A4_W, background: '#fff', fontFamily: sans, color: C.ink, boxSizing: 'border-box', overflow: 'hidden' };

/** One A4 page: the big faint logo first, everything else on top of it. */
function Sheet({ footer, stamp, index, count, children }: { footer: string; stamp?: string | null; index: number; count: number; children: ReactNode }) {
  return (
    <div data-page style={{ ...sheet, height: A4_H }}>
      <img src={MSC_LOGO} alt="" style={{ position: 'absolute', left: (A4_W - 540) / 2, top: (A4_H - 561) / 2 + 40, width: 540, height: 561, opacity: 0.09 }} />
      {stamp && (
        <div style={{ position: 'absolute', top: 500, left: 0, width: '100%', textAlign: 'center', transform: 'rotate(-24deg)', fontFamily: display, fontSize: 112, fontWeight: 600, color: 'rgba(180,67,46,0.13)', letterSpacing: '0.08em' }}>{stamp}</div>
      )}
      <div style={{ position: 'absolute', top: MARGIN, left: MARGIN, right: MARGIN }}>{children}</div>
      <div style={{ position: 'absolute', left: MARGIN, right: MARGIN, bottom: MARGIN - 14, borderTop: `1px solid ${C.grid}`, paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 10, color: C.mute }}>
        <span>{BRAND.name} · {footer}</span>
        <span>Page {index + 1} of {count}</span>
      </div>
    </div>
  );
}

/** Waits for the logo images so they're in the capture. */
async function imagesReady(root: HTMLElement) {
  await Promise.all([...root.querySelectorAll('img')].map((img) => (img.complete && img.naturalWidth ? undefined : new Promise<void>((done) => {
    img.addEventListener('load', () => done(), { once: true });
    img.addEventListener('error', () => done(), { once: true });
    window.setTimeout(done, 5000);
  }))));
}

function measure(root: HTMLElement) {
  const h = (part: string) => root.querySelector<HTMLElement>(`[data-part="${part}"]`)?.getBoundingClientRect().height ?? 0;
  return {
    top: h('top'), head: h('head'), total: h('total'), closing: h('closing'),
    rows: [...root.querySelectorAll<HTMLElement>('[data-part="row"]')].map((el) => el.getBoundingClientRect().height),
  };
}

export interface Paper {
  title: string;
  subject: string;
  /** Left side of each page's footer. */
  footer: string;
  stamp?: string | null;
  /** The part of the document on one page. Mark its parts with data-part: top, head, row, total, closing. */
  content: (page: PageSlice) => ReactNode;
  rows: number;
}

/** Lays a document out off-screen and returns the PDF. */
export async function makePdf(p: Paper) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);

  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: `${A4_W}px`, pointerEvents: 'none' });
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    // Once in a single piece to measure it, then again as real pages.
    flushSync(() => root.render(<div style={{ ...sheet, padding: `0 ${MARGIN}px` }}>{p.content({ from: 0, to: p.rows, first: true, total: true, closing: true })}</div>));
    await document.fonts.ready;
    await imagesReady(host);
    const pages = paginate(measure(host), ROOM);
    if (pages.length > MAX_PAGES) throw new Error(`That would be ${pages.length} pages. Filter the list first, or download it in Excel.`);

    flushSync(() => root.render(<>{pages.map((page, i) => <Sheet key={i} footer={p.footer} stamp={p.stamp} index={i} count={pages.length}>{p.content(page)}</Sheet>)}</>));
    await imagesReady(host);

    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const [w, h] = [pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight()];
    for (const [i, el] of [...host.querySelectorAll<HTMLElement>('[data-page]')].entries()) {
      const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false });
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h);
    }
    pdf.setProperties({ title: `${BRAND.name} — ${p.title}`, author: BRAND.name, subject: p.subject });
    return pdf;
  } finally {
    root.unmount();
    host.remove();
  }
}
