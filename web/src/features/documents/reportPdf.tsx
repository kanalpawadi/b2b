import { dateOnly, dateTime, num, timeOnly } from '../../lib/format';
import { COLOURS as C } from './colours';
import { cell, Letterhead, makePdf, stripe, th, totalCell } from './paper';
import { reportTotals, type Report, type Value } from './report';

const show = (v: Value, dayOnly?: boolean) => (v === null ? '' : typeof v === 'number' ? num(v) : v instanceof Date ? (dayOnly ? v.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : dateTime(v.toISOString())) : v);

function Table({ r, from, to, total }: { r: Report; from: number; to: number; total: boolean }) {
  const sums = reportTotals(r);
  const firstSum = sums.findIndex((s) => s !== null);
  return (
    <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
      <colgroup>{r.columns.map((c) => <col key={c.label} style={c.px ? { width: c.px } : undefined} />)}</colgroup>
      <thead data-part="head">
        <tr>{r.columns.map((c) => <th key={c.label} style={{ ...th, textAlign: c.align ?? 'left', padding: '7px 5px', fontSize: 8.5, letterSpacing: '0.04em' }}>{c.label}</th>)}</tr>
      </thead>
      <tbody>
        {r.rows.slice(from, to).map((row, n) => (
          <tr key={from + n} data-part="row" style={{ background: stripe(from + n) }}>
            {row.map((v, i) => {
              const c = r.columns[i]!;
              return <td key={i} style={{ ...cell, padding: '6px 5px', fontSize: 10.5, overflowWrap: 'break-word', textAlign: c.align ?? 'left', fontWeight: c.strong ? 700 : 400, color: c.strong ? C.ink : C.soft }}>{show(v, c.dayOnly)}</td>;
            })}
          </tr>
        ))}
        {total && firstSum > 0 && (
          <tr data-part="total">
            <td colSpan={firstSum} style={{ ...totalCell, fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase' }}>Total · {num(r.rows.length)} row{r.rows.length === 1 ? '' : 's'}</td>
            {sums.slice(firstSum).map((s, i) => <td key={i} style={{ ...totalCell, padding: '6px 5px' }}>{s === null ? '' : num(s)}</td>)}
          </tr>
        )}
      </tbody>
    </table>
  );
}

export function reportPdf(r: Report, now = new Date()) {
  const at = now.toISOString();
  return makePdf({
    title: `${r.kicker} · ${r.title}`, subject: r.kicker, footer: `${r.tab} · ${r.title}`, rows: r.rows.length,
    content: (page) => (
      <>
        {page.first && (
          <div data-part="top" style={{ paddingBottom: 18 }}>
            <Letterhead kicker={r.kicker} title={r.title} sub={`${dateOnly(at)} · ${timeOnly(at)}`} />
            {r.facts.length > 0 && <div style={{ marginTop: 18, borderLeft: `4px solid ${C.magenta}`, padding: '6px 14px', fontSize: 12, color: C.soft }}>{r.facts.join('  ·  ')}</div>}
          </div>
        )}
        {(page.to > page.from || page.total) && <Table r={r} from={page.from} to={page.to} total={page.total} />}
      </>
    ),
  });
}

export async function downloadReportPdf(r: Report) {
  (await reportPdf(r)).save(`${r.fileName}.pdf`);
}
