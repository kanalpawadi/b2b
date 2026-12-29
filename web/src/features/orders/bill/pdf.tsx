import { dateOnly, displayPhone, num, timeOnly } from '../../../lib/format';
import { BRAND } from '../../../components/Brand';
import { COLOURS as C } from '../../documents/colours';
import { caps, cell, display, Letterhead, makePdf, stripe, th, totalCell } from '../../documents/paper';
import { billTotals, ordinal, type BillData, type BillRow } from './data';

/** More numbered size columns than this won't fit on A4; sizes then go in one text column. */
const MAX_SIZE_COLS = 12;

function Top({ data: { doc, party, history } }: { data: BillData }) {
  return (
    <div data-part="top">
      <Letterhead kicker={doc.kicker} title={doc.title} sub={`${dateOnly(doc.at)} · ${timeOnly(doc.at)}`} badge={doc.status} />
      <div style={{ display: 'flex', gap: 16, padding: '22px 0' }}>
        <div style={{ flex: 1.3, border: `1px solid ${C.grid}`, borderLeft: `4px solid ${C.magenta}`, borderRadius: 12, padding: '14px 18px' }}>
          <div style={{ ...caps, color: C.magenta }}>PARTY</div>
          <div style={{ fontFamily: display, fontSize: 20, fontWeight: 600, marginTop: 6 }}>{party.name}</div>
          {party.person && <div style={{ fontSize: 12.5, color: C.soft, marginTop: 2 }}>{party.person}</div>}
          <div style={{ fontSize: 12, color: C.soft, marginTop: 8, lineHeight: 1.6 }}>
            {party.address && <div>{party.address}</div>}
            {party.phone && <div>Mobile: {displayPhone(party.phone)}</div>}
            {party.gst && <div>GSTIN: <b style={{ letterSpacing: '0.04em' }}>{party.gst}</b></div>}
          </div>
        </div>
        <div style={{ flex: 1, borderRadius: 12, padding: '14px 18px', background: C.indigo, color: '#fff' }}>
          <div style={{ ...caps, color: C.marigold }}>THIS PARTY’S ORDERS</div>
          {history ? (
            <>
              <div style={{ fontFamily: display, fontSize: 22, fontWeight: 600, marginTop: 6 }}>{history.position ? `${ordinal(history.position)} order` : 'So far'}</div>
              <div style={{ display: 'flex', gap: 22, marginTop: 14 }}>
                <Stat k="Orders" v={num(history.total)} />
                <Stat k="Completed" v={num(history.completed)} />
                <Stat k="Packs so far" v={num(history.packs)} />
              </div>
            </>
          ) : (
            <div style={{ fontSize: 12, marginTop: 8, color: 'rgba(255,255,255,0.75)' }}>This shop has no account on the app.</div>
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

/** Sr · Company · Trade name · sizes · Packs · Total qty, for one page's rows. */
function Items({ all, from, to, total }: { all: BillRow[]; from: number; to: number; total: boolean }) {
  const cols = Math.max(1, ...all.map((r) => r.sizes.length));
  const compact = cols > MAX_SIZE_COLS;
  // Column k's header lists every size that sits k-th in some row, stacked, as on a printed bill.
  const heads = Array.from({ length: compact ? 0 : cols }, (_, k) => [...new Set(all.map((r) => r.sizes[k]).filter(Boolean))] as string[]);
  const sizeW = compact ? 0 : Math.max(26, Math.min(44, Math.floor(300 / cols)));
  const sum = billTotals(all);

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
            <tr key={r.key} data-part="row" style={{ background: stripe(i) }}>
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

function Closing({ data: { doc, rows } }: { data: BillData }) {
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
          {doc.notes.map((n) => (
            <div key={n.label} style={{ background: n.bad ? '#f3dcd4' : 'rgba(224,154,44,0.14)', color: n.bad ? C.madder : undefined, borderRadius: 10, padding: 12, marginBottom: 10 }}><b>{n.label}:</b> {n.text}</div>
          ))}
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

export const billPdf = (data: BillData) => makePdf({
  title: data.doc.footer, subject: data.doc.kicker, footer: data.doc.footer, stamp: data.doc.stamp, rows: data.rows.length,
  content: (page) => (
    <>
      {page.first && <Top data={data} />}
      {(page.to > page.from || page.total) && <Items all={data.rows} from={page.from} to={page.to} total={page.total} />}
      {page.closing && <Closing data={data} />}
    </>
  ),
});

export async function downloadBillPdf(data: BillData) {
  (await billPdf(data)).save(`${data.doc.fileName}.pdf`);
}
