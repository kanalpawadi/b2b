import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { dateOnly, displayPhone, num, timeOnly } from '../../../lib/format';
import { BRAND, MSC_LOGO } from '../../../components/Brand';
import { BILL_COLOURS as C, billFileName, billTotals, ordinal, partyAddress, partyName, STATUS_LABEL, type BillData, type BillRow } from './data';
import { paginate, type BillPage } from './paginate';

// The bill is laid out as plain HTML with inline styles (so the PDF looks the
// same whatever the app's CSS does), one element per A4 page, rendered
// off-screen, photographed with html2canvas and placed on the pages by jsPDF.
// Both libraries load only when someone actually downloads a bill.

const A4_W = 794; // CSS px at 96 dpi
const A4_H = Math.round(A4_W * (297 / 210));
const MARGIN = 40;
const FOOTER = 34;
/** What's left on a page for the bill itself. */
const ROOM = A4_H - MARGIN * 2 - FOOTER;
/** More numbered size columns than this won't fit on A4; sizes then go in one text column. */
const MAX_SIZE_COLS = 12;

const display = '"Fraunces Variable", Georgia, serif';
const sans = '"Manrope Variable", system-ui, sans-serif';
const caps: React.CSSProperties = { fontSize: 10, letterSpacing: '0.14em', fontWeight: 700 };

const STATUS_TONE = {
  placed: { background: '#f8e7c8', color: '#7a4d0b' },
  completed: { background: '#dbeadf', color: '#2c5f41' },
  cancelled: { background: '#f3dcd4', color: C.madder },
};

function Letterhead({ data }: { data: BillData }) {
  const { order: o, buyer, history } = data;
  const address = partyAddress(data);
  const phone = buyer?.phone ?? o.retailer_phone;
  return (
    <div data-part="top">
      <div style={{ height: 7, borderRadius: 4, background: `linear-gradient(90deg, ${C.navy} 0 55%, ${C.magenta} 55% 85%, #4a4a4a 85%)` }} />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', paddingTop: 22 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <img src={MSC_LOGO} alt="" style={{ height: 88, width: 'auto' }} />
          <div>
            <div style={{ fontFamily: display, fontSize: 27, fontWeight: 600, lineHeight: 1.1, color: C.indigo }}>{BRAND.name}</div>
            <div style={{ marginTop: 5, fontSize: 12.5, color: C.soft }}>Ladies’ &amp; gents’ innerwear and nightwear</div>
            <div style={{ fontSize: 11.5, color: C.mute }}>Wholesale distributor · since 2000</div>
          </div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ ...caps, fontSize: 11, letterSpacing: '0.2em', color: C.magenta }}>ORDER BILL</div>
          <div style={{ fontFamily: display, fontSize: 32, fontWeight: 600, color: C.indigo, lineHeight: 1.1, marginTop: 4 }}>#{o.order_number}</div>
          <div style={{ fontSize: 12, color: C.soft, marginTop: 4 }}>{dateOnly(o.created_at)} · {timeOnly(o.created_at)}</div>
          <span style={{ display: 'inline-block', marginTop: 8, padding: '4px 11px', borderRadius: 999, fontSize: 11, fontWeight: 700, ...STATUS_TONE[o.status] }}>{STATUS_LABEL[o.status]}</span>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 16, padding: '22px 0' }}>
        <div style={{ flex: 1.3, border: `1px solid ${C.grid}`, borderLeft: `4px solid ${C.magenta}`, borderRadius: 12, padding: '14px 18px' }}>
          <div style={{ ...caps, color: C.magenta }}>PARTY</div>
          <div style={{ fontFamily: display, fontSize: 20, fontWeight: 600, marginTop: 6 }}>{partyName(data)}</div>
          <div style={{ fontSize: 12.5, color: C.soft, marginTop: 2 }}>{buyer?.full_name ?? o.retailer_name}</div>
          <div style={{ fontSize: 12, color: C.soft, marginTop: 8, lineHeight: 1.6 }}>
            {address && <div>{address}</div>}
            {phone && <div>Mobile: {displayPhone(phone)}</div>}
            {buyer?.gst_number && <div>GSTIN: <b style={{ letterSpacing: '0.04em' }}>{buyer.gst_number}</b></div>}
          </div>
        </div>
        <div style={{ flex: 1, borderRadius: 12, padding: '14px 18px', background: C.indigo, color: '#fff' }}>
          <div style={{ ...caps, color: C.marigold }}>THIS PARTY’S ORDERS</div>
          {history ? (
            <>
              <div style={{ fontFamily: display, fontSize: 22, fontWeight: 600, marginTop: 6 }}>{ordinal(history.position)} order</div>
              <div style={{ display: 'flex', gap: 22, marginTop: 14 }}>
                <Stat k="Orders" v={num(history.total)} />
                <Stat k="Completed" v={num(history.completed)} />
                <Stat k="Packs so far" v={num(history.packs)} />
              </div>
            </>
          ) : (
            <div style={{ fontSize: 12, marginTop: 8, color: 'rgba(255,255,255,0.75)' }}>This account has since been removed.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function Stat({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <div style={{ fontSize: 17, fontWeight: 700 }}>{v}</div>
      <div style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.72)', marginTop: 1 }}>{k}</div>
    </div>
  );
}

const cell: React.CSSProperties = { border: `1px solid ${C.grid}`, padding: '7px 6px', fontSize: 11.5, color: C.ink, verticalAlign: 'middle' };
const th: React.CSSProperties = { ...cell, background: C.indigo, color: '#fff', borderColor: C.indigo, fontSize: 9.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', textAlign: 'left' };

/** Sr · Company · Trade name · sizes · Packs · Total qty, for one page's rows. */
function Items({ all, from, to, total }: { all: BillRow[]; from: number; to: number; total: boolean }) {
  const cols = Math.max(1, ...all.map((r) => r.sizes.length));
  const compact = cols > MAX_SIZE_COLS;
  // Column k's header lists every size that sits k-th in some row, stacked, as on a printed bill.
  const heads = Array.from({ length: compact ? 0 : cols }, (_, k) => [...new Set(all.map((r) => r.sizes[k]).filter(Boolean))] as string[]);
  const sizeW = compact ? 0 : Math.max(26, Math.min(44, Math.floor(300 / cols)));
  const sum = billTotals(all);
  // Tints are see-through so the logo behind the page still shows.
  const totalCell: React.CSSProperties = { ...cell, textAlign: 'right', fontWeight: 800, background: 'rgba(224,154,44,0.2)', borderTop: `2px solid ${C.indigo}` };

  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
      <colgroup>
        <col style={{ width: 30 }} />
        <col style={{ width: compact ? 120 : 104 }} />
        <col />
        {compact ? <col style={{ width: 220 }} /> : heads.map((_, k) => <col key={k} style={{ width: sizeW }} />)}
        <col style={{ width: 46 }} />
        <col style={{ width: 54 }} />
      </colgroup>
      <thead data-part="head">
        <tr>
          <th style={{ ...th, textAlign: 'center' }}>Sr</th>
          <th style={th}>Company</th>
          <th style={th}>Trade name</th>
          {compact ? <th style={th}>Sizes (pieces)</th> : heads.map((labels, k) => (
            <th key={k} style={{ ...th, textAlign: 'center', padding: '5px 2px', letterSpacing: 0, textTransform: 'none', fontSize: 9, lineHeight: 1.25 }}>
              {labels.slice(0, 4).map((l) => <div key={l} style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>{l}</div>)}
              {labels.length > 4 && <div style={{ opacity: 0.7 }}>+{labels.length - 4}</div>}
            </th>
          ))}
          <th style={{ ...th, textAlign: 'right' }}>Packs</th>
          <th style={{ ...th, textAlign: 'right' }}>Total qty</th>
        </tr>
      </thead>
      <tbody>
        {all.slice(from, to).map((r, n) => {
          const i = from + n;
          return (
            <tr key={r.key} data-part="row" style={{ background: i % 2 ? 'rgba(30,42,74,0.045)' : 'transparent' }}>
              <td style={{ ...cell, textAlign: 'center', color: C.mute }}>{i + 1}</td>
              <td style={{ ...cell, fontWeight: 700, fontSize: 11 }}>{r.company}</td>
              <td style={cell}>
                <div style={{ fontWeight: 700 }}>{r.name}</div>
                {r.trade && <div style={{ fontSize: 10, color: C.mute }}>{r.trade}</div>}
              </td>
              {compact ? (
                <td style={{ ...cell, fontSize: 10.5, color: C.soft }}>{r.sizes.filter((s) => r.qty[s]).map((s) => `${s}×${r.qty[s]}`).join('  ')}</td>
              ) : heads.map((_, k) => {
                const size = r.sizes[k];
                const q = size ? r.qty[size] : 0;
                return (
                  <td key={k} style={{ ...cell, textAlign: 'center', fontWeight: 700, padding: '5px 2px' }}>
                    {/* A heading shared by several sizes (80 / S / M) can't say which one this is, so the cell does. */}
                    {q && heads[k]!.length > 1 ? <div style={{ fontSize: 8.5, fontWeight: 600, color: C.mute, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden' }}>{size}</div> : null}
                    {q ? num(q) : ''}
                  </td>
                );
              })}
              <td style={{ ...cell, textAlign: 'right', fontWeight: 700 }}>{num(r.packs)}</td>
              <td style={{ ...cell, textAlign: 'right', fontWeight: 700 }}>{num(r.pieces)}</td>
            </tr>
          );
        })}
        {total && (
          <tr data-part="total">
            <td colSpan={3 + (compact ? 1 : heads.length)} style={{ ...totalCell, fontSize: 10.5, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Total</td>
            <td style={totalCell}>{num(sum.packs)}</td>
            <td style={totalCell}>{num(sum.pieces)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

function Closing({ data: { order: o, rows } }: { data: BillData }) {
  const sum = billTotals(rows);
  const big = (k: string, v: string) => (
    <div style={{ textAlign: 'center' }}>
      <div style={{ ...caps, color: 'rgba(255,255,255,0.75)' }}>{k}</div>
      <div style={{ fontFamily: display, fontSize: 27, fontWeight: 600 }}>{v}</div>
    </div>
  );
  return (
    <div data-part="closing" style={{ paddingTop: 18 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, alignItems: 'flex-start' }}>
        <div style={{ flex: 1, fontSize: 12, color: C.soft, lineHeight: 1.6 }}>
          {o.note && <div style={{ background: 'rgba(224,154,44,0.14)', borderRadius: 10, padding: 12, marginBottom: 10 }}><b>Note from the shop:</b> {o.note}</div>}
          {o.cancel_reason && <div style={{ background: '#f3dcd4', color: C.madder, borderRadius: 10, padding: 12 }}><b>Cancelled:</b> {o.cancel_reason}</div>}
        </div>
        <div style={{ width: 310, borderRadius: 12, padding: '14px 16px', background: `linear-gradient(135deg, ${C.navy}, ${C.indigo})`, color: '#fff', display: 'flex', justifyContent: 'space-around' }}>
          {big('TOTAL PACKS', num(sum.packs))}
          <div style={{ width: 1, background: 'rgba(255,255,255,0.25)' }} />
          {big('TOTAL PIECES', num(sum.pieces))}
        </div>
      </div>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, paddingTop: 58 }}>
        <Signature label="Receiver’s signature" />
        <Signature label={`for ${BRAND.name} · Authorised signatory`} align="right" />
      </div>
    </div>
  );
}

function Signature({ label, align = 'left' }: { label: string; align?: 'left' | 'right' }) {
  return (
    <div style={{ width: 270, textAlign: align, borderTop: `1px solid ${C.mute}`, paddingTop: 6, fontSize: 10.5, color: C.soft }}>{label}</div>
  );
}

const sheet: React.CSSProperties = { position: 'relative', width: A4_W, background: '#fff', fontFamily: sans, color: C.ink, boxSizing: 'border-box', overflow: 'hidden' };

/** One A4 page: the big faint logo first, everything else on top of it. */
function BillSheet({ data, page, index, count }: { data: BillData; page: BillPage; index: number; count: number }) {
  const { order: o, rows } = data;
  return (
    <div data-page style={{ ...sheet, height: A4_H }}>
      <img src={MSC_LOGO} alt="" style={{ position: 'absolute', left: (A4_W - 540) / 2, top: (A4_H - 561) / 2 + 40, width: 540, height: 561, opacity: 0.09 }} />
      {o.status === 'cancelled' && (
        <div style={{ position: 'absolute', top: 500, left: 0, width: '100%', textAlign: 'center', transform: 'rotate(-24deg)', fontFamily: display, fontSize: 112, fontWeight: 600, color: 'rgba(180,67,46,0.13)', letterSpacing: '0.08em' }}>CANCELLED</div>
      )}
      <div style={{ position: 'absolute', top: MARGIN, left: MARGIN, right: MARGIN }}>
        {page.first && <Letterhead data={data} />}
        {(page.to > page.from || page.total) && <Items all={rows} from={page.from} to={page.to} total={page.total} />}
        {page.closing && <Closing data={data} />}
      </div>
      <div style={{ position: 'absolute', left: MARGIN, right: MARGIN, bottom: MARGIN - 14, borderTop: `1px solid ${C.grid}`, paddingTop: 8, display: 'flex', justifyContent: 'space-between', fontSize: 10, color: C.mute }}>
        <span>{BRAND.name} · Order #{o.order_number}</span>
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

/** Lays the bill out off-screen and returns the PDF. */
export async function billPdf(data: BillData) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import('html2canvas-pro'), import('jspdf')]);

  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', left: '-10000px', top: '0', width: `${A4_W}px`, pointerEvents: 'none' });
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    // Once in a single piece to measure it, then again as real pages.
    flushSync(() => root.render(
      <div style={{ ...sheet, padding: `0 ${MARGIN}px` }}>
        <Letterhead data={data} />
        <Items all={data.rows} from={0} to={data.rows.length} total />
        <Closing data={data} />
      </div>,
    ));
    await document.fonts.ready;
    await imagesReady(host);
    const pages = paginate(measure(host), ROOM);

    flushSync(() => root.render(<>{pages.map((p, i) => <BillSheet key={i} data={data} page={p} index={i} count={pages.length} />)}</>));
    await imagesReady(host);

    const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
    const [w, h] = [pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight()];
    for (const [i, el] of [...host.querySelectorAll<HTMLElement>('[data-page]')].entries()) {
      const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false });
      if (i > 0) pdf.addPage();
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, w, h);
    }
    pdf.setProperties({ title: `${BRAND.name} — Order #${data.order.order_number}`, author: BRAND.name, subject: 'Order bill' });
    return pdf;
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function downloadBillPdf(data: BillData) {
  (await billPdf(data)).save(billFileName(data.order.order_number, 'pdf'));
}
