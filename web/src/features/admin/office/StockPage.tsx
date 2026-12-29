import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, Boxes, ClipboardCheck, History, Hourglass, PackageX, Pencil } from 'lucide-react';
import { useCompanies } from '../../../lib/queries';
import { useStock, useStockCompanies, type StockCompany, type StockRow } from '../../../lib/officeQueries';
import { byProduct, matches, matchesFilter, packs, type StockFilter, type StockProduct } from '../../../lib/stock';
import { friendlyError } from '../../../lib/supabase';
import { num } from '../../../lib/format';
import { Button, Card, Empty, PageHeader, Skeleton } from '../../../components/ui';
import { listChild, listParent, Page } from '../../../components/motion';
import { CompanyLogo } from '../../../components/CompanyLogo';
import { ProductImage } from '../../catalogue/Swatch';
import { DownloadButtons } from '../../documents/DownloadButtons';
import { stockReport } from '../../documents/report';
import { Figure, SearchBox, StatePill } from './parts';
import { StockEditor } from './StockEditor';
import { StockHistory } from './StockHistory';

const FILTERS: { value: Exclude<StockFilter, 'all'>; label: string; icon: React.ReactNode; of: (c: StockCompany) => number; tone: string }[] = [
  { value: 'out', label: 'Out of stock', icon: <PackageX className="size-4" />, of: (c) => c.out, tone: 'text-madder' },
  { value: 'low', label: 'Low', icon: <AlertTriangle className="size-4" />, of: (c) => c.low, tone: 'text-[#8a5a10]' },
  { value: 'not_counted', label: 'Not counted', icon: <ClipboardCheck className="size-4" />, of: (c) => c.not_counted, tone: 'text-ink-soft' },
  { value: 'pending', label: 'Pending on orders', icon: <Hourglass className="size-4" />, of: (c) => c.pending, tone: 'text-indigo' },
];
const SHOWN = 40;

/** Company → product → sizes. The company, filter and search live in the address. */
export function StockPage() {
  const [params, setParams] = useSearchParams();
  const companyId = params.get('company');
  const filter = (FILTERS.find((f) => f.value === params.get('show'))?.value ?? 'all') as StockFilter;
  const search = params.get('q') ?? '';
  const listing = Boolean(companyId || filter !== 'all' || search);

  const companies = useStockCompanies();
  const logos = useCompanies({ includeHidden: true });
  const stock = useStock(companyId, listing);
  const [editing, setEditing] = useState<{ id: string; start?: 'count' } | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [limit, setLimit] = useState(SHOWN);

  const change = (patch: Record<string, string | null>, replace = true) => {
    setLimit(SHOWN);
    setParams((cur) => {
      const next = new URLSearchParams(cur);
      for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
      return next;
    }, { replace });
  };

  const company = companies.data?.find((c) => c.company_id === companyId);
  const all = useMemo(() => byProduct(stock.data ?? []), [stock.data]);
  // A product is listed when any of its sizes matches, and then with all of its sizes.
  const products = useMemo(() => all.filter((p) => p.sizes.some((s) => matchesFilter(s, filter)) && matches(search, p.name, p.trade, p.company, ...p.sizes.map((s) => s.size))), [all, filter, search]);
  const rows: StockRow[] = products.flatMap((p) => p.sizes.filter((s) => matchesFilter(s, filter)));
  const scope = companyId ? companies.data?.filter((c) => c.company_id === companyId) ?? [] : companies.data ?? [];
  const opened = all.find((p) => p.id === editing?.id);
  const past = all.find((p) => p.id === history);

  // While counting, "Save & next" goes to the next product with an uncounted size.
  const nextToCount = opened && all.slice(all.indexOf(opened) + 1).find((p) => p.notCounted && p.live);

  return (
    <Page>
      <PageHeader eyebrow="Stock" title={company ? company.company_name : <>What’s on the <em className="text-indigo">shelf</em></>}>
        {listing && <DownloadButtons disabled={!rows.length} report={() => stockReport(rows, company?.company_name ?? 'All companies', [filter === 'all' ? 'All sizes' : FILTERS.find((f) => f.value === filter)!.label, ...(search ? [`Search: ${search}`] : []), `${num(products.length)} products`])} />}
      </PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {FILTERS.map((f) => (
          <button key={f.value} onClick={() => change({ show: filter === f.value ? null : f.value })} aria-pressed={filter === f.value}
            className={clsx('flex items-center gap-3 rounded-2xl border p-3.5 text-left transition sm:p-4', filter === f.value ? 'border-indigo bg-indigo text-paper' : 'border-line bg-card hover:border-line-strong')}>
            <span className={clsx('grid size-9 shrink-0 place-items-center rounded-full', filter === f.value ? 'bg-paper/15' : clsx('bg-paper-2', f.tone))}>{f.icon}</span>
            <span className="min-w-0">
              <span className="tabular block font-display text-xl leading-none font-medium">{companies.data ? num(scope.reduce((s, c) => s + f.of(c), 0)) : '–'}</span>
              <span className={clsx('mt-1 block text-xs font-semibold', filter === f.value ? 'text-paper/75' : 'text-ink-mute')}>{f.label}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="mb-6 flex items-center gap-3">
        {listing && <button onClick={() => change({ company: null, show: null, q: null })} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-4 text-sm font-semibold text-ink-soft hover:border-indigo hover:text-indigo"><ArrowLeft className="size-4" /> <span className="hidden sm:inline">All companies</span></button>}
        <SearchBox value={search} onChange={(q) => change({ q: q || null })} placeholder={company ? `Search ${company.company_name}` : 'Search all products'} className="flex-1 sm:max-w-md" />
      </div>

      {companies.isError || stock.isError ? (
        <Empty icon={<Boxes className="size-7" />} title="Couldn’t load the stock" body={friendlyError(companies.error ?? stock.error)} action={<Button variant="outline" onClick={() => { companies.refetch(); if (listing) stock.refetch(); }}>Retry</Button>} />
      ) : !listing ? (
        companies.isPending ? <div className="grid gap-3 md:grid-cols-2">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-36" />)}</div>
          : !companies.data.length ? <Empty icon={<Boxes className="size-7" />} title="No products yet" body="Add products under Companies, then count them here." />
            : (
              <motion.ul variants={listParent} initial="hidden" animate="show" className="grid gap-3 md:grid-cols-2">
                {companies.data.map((c) => <CompanyCard key={c.company_id} c={c} logo={logos.data?.find((l) => l.id === c.company_id)?.logo_path ?? null} onOpen={() => change({ company: c.company_id }, false)} />)}
              </motion.ul>
            )
      ) : stock.isPending ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44" />)}</div>
      ) : !products.length ? (
        <Empty icon={<Boxes className="size-7" />} title="Nothing here" body={filter === 'all' ? 'No product matches your search.' : 'No size is in this state. That’s a good thing.'} />
      ) : (
        <>
          <ul className="space-y-3">
            {products.slice(0, limit).map((p) => <ProductCard key={p.id} p={p} filter={filter} showCompany={!companyId} onEdit={() => setEditing({ id: p.id })} onHistory={() => setHistory(p.id)} />)}
          </ul>
          {products.length > limit && <div className="grid place-items-center py-6"><Button variant="outline" onClick={() => setLimit(limit + SHOWN)}>Show more ({num(products.length - limit)} left)</Button></div>}
        </>
      )}

      {opened && <StockEditor key={opened.id} product={opened} start={editing!.start} onClose={() => setEditing(null)} onNext={opened.notCounted > 0 && nextToCount ? () => setEditing({ id: nextToCount.id, start: 'count' }) : undefined} />}
      {past && <StockHistory product={past} onClose={() => setHistory(null)} />}
    </Page>
  );
}

function CompanyCard({ c, logo, onOpen }: { c: StockCompany; logo: string | null; onOpen: () => void }) {
  const done = c.sizes ? Math.round(((c.sizes - c.not_counted) / c.sizes) * 100) : 100;
  return (
    <motion.li variants={listChild}>
      <button onClick={onOpen} className="w-full rounded-[var(--radius-card)] border border-line bg-card p-4 text-left transition hover:border-line-strong hover:shadow-[var(--shadow-lift)]">
        <div className="flex items-center gap-3">
          <CompanyLogo path={logo} name={c.company_name} className="size-12 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-lg font-medium">{c.company_name}</p>
            <p className="text-xs text-ink-mute">{num(c.products)} product{c.products === 1 ? '' : 's'} · {num(c.sizes)} sizes</p>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2">
          <Figure label="On shelf" value={c.on_shelf} />
          <Figure label="Set aside" value={c.set_aside} />
          <Figure label="Out" value={c.out} tone={c.out ? 'bad' : undefined} />
          <Figure label="Pending" value={c.pending} tone={c.pending ? 'bad' : undefined} />
        </div>
        <div className="mt-3 flex items-center gap-3 text-xs text-ink-mute">
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-paper-2"><span className="block h-full rounded-full bg-leaf" style={{ width: `${done}%` }} /></span>
          {c.not_counted ? `${num(c.not_counted)} to count` : 'All counted'}
        </div>
      </button>
    </motion.li>
  );
}

function ProductCard({ p, filter, showCompany, onEdit, onHistory }: { p: StockProduct; filter: StockFilter; showCompany: boolean; onEdit: () => void; onHistory: () => void }) {
  return (
    <li>
      <Card className={clsx('p-4 sm:p-5', !p.live && 'opacity-75')}>
        <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
          <ProductImage path={p.image} name={p.name} category={p.trade} className="size-16 shrink-0" rounded="rounded-xl" />
          <div className="min-w-0 flex-1 basis-40">
            <p className="label-caps truncate">{showCompany ? `${p.company} · ` : ''}{p.trade}</p>
            <p className="font-display text-lg leading-snug font-medium break-words">{p.name}</p>
            <p className="tabular mt-0.5 text-sm text-ink-mute">
              {p.notCounted === p.sizes.length ? 'Not counted yet' : <><b className="text-ink">{num(p.free)}</b> free of {num(p.onShelf)} on shelf</>}
              {p.pending > 0 && <span className="font-semibold text-madder"> · {packs(p.pending)} pending</span>}
              {!p.live && ' · hidden from shops'}
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" icon={<History className="size-4" />} onClick={onHistory} aria-label={`History of ${p.name}`}><span className="hidden sm:inline">History</span></Button>
            <Button size="sm" variant={p.notCounted ? 'accent' : 'outline'} icon={<Pencil className="size-4" />} onClick={onEdit}>{p.notCounted === p.sizes.length ? 'Count' : 'Update'}</Button>
          </div>
        </div>
        <div className="no-scrollbar -mx-4 mt-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
          <table className="tabular w-full min-w-[440px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-[10.5px] tracking-[0.08em] text-ink-mute uppercase">
                <th className="py-1.5 font-semibold">Size</th>
                {['On shelf', 'Set aside', 'Free', 'Pending', 'Low at'].map((h) => <th key={h} className="py-1.5 text-right font-semibold">{h}</th>)}
                <th className="py-1.5 pl-4 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {p.sizes.map((s) => (
                <tr key={s.pack_id} className={clsx(filter !== 'all' && !matchesFilter(s, filter) && 'opacity-45')}>
                  <td className="py-2 font-semibold">{s.size}{!s.live && p.live && <span className="font-normal text-ink-mute"> (off)</span>}</td>
                  {[s.on_shelf, s.set_aside, s.free].map((n, i) => <td key={i} className={clsx('py-2 text-right', i === 2 && 'font-bold')}>{n === null ? '—' : num(n)}</td>)}
                  <td className={clsx('py-2 text-right', s.pending > 0 && 'font-bold text-madder')}>{s.pending ? num(s.pending) : '—'}</td>
                  <td className="py-2 text-right text-ink-mute">{s.low_at ?? '—'}</td>
                  <td className="py-1.5 pl-4"><StatePill state={s.state} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </li>
  );
}
