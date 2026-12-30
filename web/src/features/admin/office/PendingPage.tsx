import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { CheckCircle2, ChevronRight, Hourglass, PackagePlus, Pause, Pencil, Plus } from 'lucide-react';
import { loadColours, useMaster, usePending, type MasterRow, type PendingRow } from '../../../lib/officeQueries';
import { filterPending, options, packs, shopKey } from '../../../lib/stock';
import { friendlyError } from '../../../lib/supabase';
import { num, relative } from '../../../lib/format';
import { Button, Card, Empty, PageHeader, Segmented, Skeleton } from '../../../components/ui';
import { Page } from '../../../components/motion';
import { ProductImage } from '../../catalogue/Swatch';
import { DownloadButtons } from '../../documents/DownloadButtons';
import { masterReport, masterSheet, pendingReport, pendingSheet } from '../../documents/report';
import { loadPendingBill } from '../../orders/bill/data';
import { FilterSelect, SearchBox, Tag } from './parts';
import { EntrySheet, MasterSheet, OrderPendingSheet } from './PendingSheets';
import { StockEditorFor } from './StockEditor';

const SHOWN = 60;

/** Who is waiting (Pending list), and the same packs added up to buy from (Master list). */
export function PendingPage() {
  const [params, setParams] = useSearchParams();
  const master = params.get('view') === 'master';
  const f = { search: params.get('q') ?? '', companyId: params.get('company') ?? '', tradeId: params.get('category') ?? '', shop: master ? '' : params.get('shop') ?? '' };
  const pending = usePending();
  const totals = useMaster();
  const [limit, setLimit] = useState(SHOWN);
  const [sheet, setSheet] = useState<{ kind: 'add' } | { kind: 'entry'; row: PendingRow } | { kind: 'total'; row: MasterRow } | { kind: 'receive'; row: MasterRow } | null>(null);
  const close = () => setSheet(null);

  const change = (patch: Record<string, string>) => {
    setLimit(SHOWN);
    setParams((cur) => {
      const next = new URLSearchParams(cur);
      for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
      return next;
    }, { replace: true });
  };

  const all = pending.data ?? [];
  const rows = useMemo(() => filterPending(pending.data ?? [], f), [pending.data, f.search, f.companyId, f.tradeId, f.shop]);
  const sums = useMemo(() => filterPending(totals.data ?? [], { ...f, shop: '' }), [totals.data, f.search, f.companyId, f.tradeId]);
  const list = master ? totals : pending;
  const shownPacks = (master ? sums : rows).reduce((s, r) => s + r.pending, 0);
  const pieces = master ? sums.reduce((s, r) => s + r.pending_pieces, 0) : rows.reduce((s, r) => s + r.pending * r.pieces, 0);

  const companies = options(all, (r) => r.company_id, (r) => r.company_name);
  const trades = options(all, (r) => r.trade_id, (r) => r.trade_name);
  const shops = options(all, shopKey, (r) => r.shop_name);
  const name = (list: { value: string; label: string }[], v: string) => list.find((o) => o.value === v)?.label;
  const facts = [name(companies, f.companyId) ?? 'All companies', ...(f.tradeId ? [name(trades, f.tradeId) ?? ''] : []), ...(f.search ? [`Search: ${f.search}`] : []), `${num(shownPacks)} packs`];
  const filtered = Boolean(f.search || f.companyId || f.tradeId || f.shop);
  const shopRows = f.shop ? all.filter((r) => shopKey(r) === f.shop) : [];

  return (
    <Page>
      <PageHeader eyebrow="Pending" title={master ? <>What to <em className="text-indigo">buy</em></> : <>Who is <em className="text-indigo">waiting</em></>}>
        <div className="flex flex-wrap gap-2">
          {master ? <DownloadButtons key="m" disabled={!sums.length} report={() => masterReport(sums, name(companies, f.companyId) ?? 'All companies', facts)}
                sheet={async () => masterSheet(sums, await loadColours(), name(companies, f.companyId) ?? 'All companies', facts)} />
            : <DownloadButtons key="p" disabled={!rows.length} report={() => pendingReport(rows, name(shops, f.shop) ?? 'All shops', facts)}
                sheet={async () => pendingSheet(rows, await loadColours(), name(shops, f.shop) ?? 'All shops', facts)} />}
          <Button size="sm" icon={<Plus className="size-4" />} onClick={() => setSheet({ kind: 'add' })}>Add entry</Button>
        </div>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Segmented id="pending-view" value={master ? 'master' : 'list'} onChange={(v) => change({ view: v === 'master' ? 'master' : '' })} options={[{ value: 'list', label: 'Pending list' }, { value: 'master', label: 'Master list' }]} />
        <p className="tabular text-sm text-ink-mute" aria-live="polite">{list.data && <><b className="text-ink">{packs(shownPacks)}</b> · {num(pieces)} pcs</>}</p>
      </div>
      <div className="mb-6 flex flex-wrap items-center gap-2.5">
        <SearchBox value={f.search} onChange={(q) => change({ q })} placeholder={master ? 'Search product or company' : 'Search shop, product or order no.'} className="min-w-full flex-1 sm:min-w-64" />
        {!master && <FilterSelect label="All shops" value={f.shop} onChange={(shop) => change({ shop })} options={shops} />}
        <FilterSelect label="All companies" value={f.companyId} onChange={(company) => change({ company })} options={companies} />
        <FilterSelect label="All categories" value={f.tradeId} onChange={(category) => change({ category })} options={trades} />
      </div>
      {shopRows.length > 0 && !master && f.shop !== 'office' && (
        <Card className="mb-5 flex flex-wrap items-center gap-3 border-marigold bg-marigold-100/50 p-4">
          <p className="min-w-0 flex-1 basis-52 text-sm"><b>{shopRows[0]!.shop_name}</b> is waiting for {packs(shopRows.reduce((s, r) => s + r.pending, 0))}.</p>
          <DownloadButtons name="Pending bill" bill={() => loadPendingBill(shopRows)} />
        </Card>
      )}

      {list.isPending ? (
        <div className="space-y-2.5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : list.isError ? (
        <Empty icon={<Hourglass className="size-7" />} title="Couldn’t load the list" body={friendlyError(list.error)} action={<Button variant="outline" onClick={() => list.refetch()}>Retry</Button>} />
      ) : !(master ? sums : rows).length ? (
        <Empty icon={<CheckCircle2 className="size-7" />} title={filtered ? 'Nothing matches' : 'Nothing is pending'} body={filtered ? 'Try fewer filters.' : 'When an order needs more packs than are free, the rest shows up here.'} />
      ) : master ? (
        <MasterTable rows={sums} onOpen={(row) => setSheet({ kind: 'total', row })} onReceive={(row) => setSheet({ kind: 'receive', row })} />
      ) : (
        <>
          <ul className="space-y-2.5">{rows.slice(0, limit).map((r) => <PendingItem key={r.entry_id} r={r} onEdit={() => setSheet({ kind: 'entry', row: r })} />)}</ul>
          {rows.length > limit && <div className="grid place-items-center py-6"><Button variant="outline" onClick={() => setLimit(limit + SHOWN)}>Show more ({num(rows.length - limit)} left)</Button></div>}
        </>
      )}

      {sheet?.kind === 'add' && <EntrySheet row={null} all={all} onClose={close} />}
      {sheet?.kind === 'entry' && (sheet.row.source === 'order' ? <OrderPendingSheet key={sheet.row.entry_id} row={sheet.row} onClose={close} /> : <EntrySheet key={sheet.row.entry_id} row={sheet.row} all={all} onClose={close} />)}
      {sheet?.kind === 'total' && <MasterSheet row={sheet.row} waiting={all.filter((r) => r.pack_id === sheet.row.pack_id)} onClose={close} onOpen={(row) => setSheet({ kind: 'entry', row })} onReceive={() => setSheet({ kind: 'receive', row: sheet.row })} />}
      {sheet?.kind === 'receive' && <StockEditorFor companyId={sheet.row.company_id} productId={sheet.row.product_id} onClose={close} />}
    </Page>
  );
}

function PendingItem({ r, onEdit }: { r: PendingRow; onEdit: () => void }) {
  return (
    <li className="flex items-center gap-3 rounded-2xl border border-line bg-card p-3 sm:gap-4 sm:p-4">
      <ProductImage path={r.image_path} name={r.product_name} category={r.trade_name} className="size-14 shrink-0" rounded="rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-2"><span className="truncate font-semibold">{r.shop_name}</span>
          {r.order_id ? <Link to={`/admin/orders/${r.order_id}`} className="tabular shrink-0 text-sm font-semibold text-indigo hover:underline">#{r.order_number}</Link> : <Tag className="bg-paper-2 text-ink-mute">{r.source === 'office' ? 'Office' : 'By hand'}</Tag>}
          {r.hold && <Tag className="bg-marigold-100 text-[#8a5a10]"><Pause className="size-3" /> On hold</Tag>}
        </p>
        <p className="mt-0.5 line-clamp-2 text-sm text-ink-soft">{r.product_name} · <b className="text-ink">size {r.size}</b> <span className="text-ink-mute">· {r.company_name}</span></p>
        <p className="tabular mt-0.5 text-xs text-ink-mute">{r.source === 'order' && <>{num(r.ordered)} ordered · {num(r.sent)} sent{r.set_aside > 0 && ` · ${num(r.set_aside)} ready`} · </>}{relative(r.created_at)}{r.note && <span className="text-ink-soft"> · “{r.note}”</span>}</p>
      </div>
      <p className="tabular shrink-0 text-right"><span className="block font-display text-2xl leading-none font-medium text-madder">{num(r.pending)}</span><span className="text-[11px] text-ink-mute">pack{r.pending === 1 ? '' : 's'}</span></p>
      <button onClick={onEdit} aria-label={`Edit ${r.product_name} size ${r.size} for ${r.shop_name}`} className="grid size-10 shrink-0 place-items-center rounded-full border border-line-strong text-ink-soft transition hover:border-indigo hover:bg-indigo hover:text-paper"><Pencil className="size-4" /></button>
    </li>
  );
}

function MasterTable({ rows, onOpen, onReceive }: { rows: MasterRow[]; onOpen: (r: MasterRow) => void; onReceive: (r: MasterRow) => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, MasterRow[]>();
    rows.forEach((r) => m.set(r.company_id, [...(m.get(r.company_id) ?? []), r]));
    return [...m.values()];
  }, [rows]);
  return (
    <div className="space-y-6">
      {groups.map((g) => (
        <Card key={g[0]!.company_id} className="overflow-hidden">
          <div className="flex items-baseline justify-between gap-3 border-b border-line bg-paper-2/60 px-4 py-3">
            <h2 className="truncate font-display text-xl font-medium">{g[0]!.company_name}</h2>
            <p className="tabular shrink-0 text-sm font-semibold">{packs(g.reduce((s, r) => s + r.pending, 0))} <span className="font-normal text-ink-mute">· {num(g.reduce((s, r) => s + r.pending_pieces, 0))} pcs</span></p>
          </div>
          <ul className="divide-y divide-line">
            {g.map((r) => (
              <li key={r.pack_id} className="flex items-center gap-2 pr-3 transition hover:bg-paper-2/40 sm:pr-4">
                <button onClick={() => onOpen(r)} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 text-left">
                  <span className="w-12 shrink-0 font-display text-lg font-medium break-words">{r.size}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold">{r.product_name}</span>
                    <span className="block text-xs text-ink-mute">{r.trade_name} · {r.shops ? `${num(r.shops)} shop${r.shops === 1 ? '' : 's'}` : 'office only'}<span className="hidden sm:inline"> · since {relative(r.waiting_since)}</span>{!r.counted && <span className="font-semibold text-[#8a5a10]"> · not counted</span>}</span>
                  </span>
                  <span className="tabular shrink-0 text-right"><span className="block font-bold">{packs(r.pending)}</span><span className="block text-xs text-ink-mute">{num(r.pending_pieces)} pcs</span></span>
                  <ChevronRight className="hidden size-4 shrink-0 text-ink-mute sm:block" />
                </button>
                <Button size="sm" variant="outline" className={clsx('shrink-0 max-sm:!px-3')} icon={<PackagePlus className="size-4" />} aria-label={`Receive ${r.product_name}`} onClick={() => onReceive(r)}><span className="hidden sm:inline">Receive</span></Button>
              </li>
            ))}
          </ul>
        </Card>
      ))}
    </div>
  );
}
