import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import clsx from 'clsx';
import { ArrowUpRight, CalendarClock, Eye, Megaphone, Pencil, Send, Trash2, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import {
  useAnnouncements, useBreakdown, useDashboard, useDeleteAnnouncement, useDirectory, useEditAnnouncement, useNotifications, useOrders, useOrdersSince, usePostAnnouncement,
} from '../../lib/queries';
import { dateTime, istStart, num, relative, timeOnly } from '../../lib/format';
import { friendlyError } from '../../lib/supabase';
import { Button, Card, Confirm, Field, Input, OrderPill, PageHeader, Sheet, Skeleton, TextArea } from '../../components/ui';
import { AlertIcon, alertLink } from '../notifications/Alerts';
import { ease, listChild, listParent, Page, Ticker } from '../../components/motion';
import { useMe } from '../auth/AuthProvider';
import { useStockGlance } from '../../lib/officeQueries';
import type { Announcement, BreakdownRow, DashboardStats } from '../../lib/types';

function Stat({ label, value, format, tone, to, onOpen }: {
  label: string; value: number; format: (n: number) => string; tone?: 'dark' | 'accent'; to?: string; onOpen?: () => void;
}) {
  const live = Boolean(to || onOpen);
  const body = (
    <motion.div variants={listChild} whileHover={live ? { y: -3 } : undefined} className={clsx(
      'relative h-full overflow-hidden rounded-[var(--radius-card)] border p-5 text-left',
      tone === 'dark' ? 'weave grain border-indigo text-paper' : tone === 'accent' ? 'border-marigold bg-marigold text-indigo' : 'border-line bg-card',
    )}>
      <p className={clsx('relative text-[11px] font-semibold tracking-[0.14em] uppercase', tone === 'dark' ? 'text-paper/60' : tone === 'accent' ? 'text-indigo/85' : 'text-ink-mute')}>{label}</p>
      {onOpen ? (
        // The figure stays hidden until the card is opened.
        <p className="relative mt-3 flex items-center gap-2 font-display text-[17px] leading-[38px] font-medium whitespace-nowrap sm:text-[22px]">
          <span className={clsx('grid size-8 shrink-0 place-items-center rounded-full transition-transform group-hover:scale-110 sm:size-9', tone === 'dark' ? 'bg-paper/15' : 'bg-indigo-100 text-indigo')}><Eye className="size-4" /></span>
          Tap to view
        </p>
      ) : (
        <p className="relative mt-3 font-display text-[38px] leading-none font-medium"><Ticker value={value} format={format} /></p>
      )}
      {to && <ArrowUpRight className="absolute top-4 right-4 size-4 opacity-50" />}
    </motion.div>
  );
  if (to) return <Link to={to}>{body}</Link>;
  if (onOpen) return <button type="button" onClick={onOpen} className="group block h-full w-full rounded-[var(--radius-card)] focus-visible:ring-4 focus-visible:ring-indigo/30 focus-visible:outline-none" aria-haspopup="dialog">{body}</button>;
  return body;
}

/** Companies, each with its products ranked by packs. Companies with the most packs come first. */
function byCompany(rows: BreakdownRow[]) {
  const m = new Map<string, { company: string; packs: number; pieces: number; products: BreakdownRow[] }>();
  for (const r of rows) {
    const g = m.get(r.company_name) ?? { company: r.company_name, packs: 0, pieces: 0, products: [] };
    g.packs += r.packs;
    g.pieces += r.pieces;
    g.products.push(r);
    m.set(r.company_name, g);
  }
  const groups = [...m.values()];
  groups.forEach((g) => g.products.sort((a, b) => b.packs - a.packs || b.pieces - a.pieces || a.product_name.localeCompare(b.product_name)));
  return groups.sort((a, b) => b.packs - a.packs || a.company.localeCompare(b.company));
}

/** Company → products, rank-wise, as a list. Shared by the Product summary card and the packs popup. */
function CompanyRanking({ rows, limit }: { rows: BreakdownRow[]; limit?: number }) {
  const groups = useMemo(() => byCompany(rows), [rows]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <motion.ol variants={listParent} initial="hidden" animate="show" className="space-y-5">
      {groups.map((g) => {
        const top = g.products[0]!.packs || 1;
        const all = open[g.company] || !limit;
        const shown = all ? g.products : g.products.slice(0, limit);
        return (
          <motion.li key={g.company} variants={listChild}>
            <div className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5">
              <p className="min-w-0 truncate font-display text-lg font-medium">{g.company}</p>
              <p className="tabular shrink-0 text-sm font-semibold">{num(g.packs)} packs <span className="font-normal text-ink-mute">· {num(g.pieces)} pcs</span></p>
            </div>
            <ol className="mt-2.5 space-y-2.5">
              {shown.map((p, i) => (
                <li key={p.product_name}>
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 truncate"><span className="tabular mr-2 inline-block w-4 font-display text-ink-mute italic">{i + 1}</span><span className="font-semibold">{p.product_name}</span></span>
                    <span className="tabular shrink-0 font-semibold">{num(p.packs)} <span className="font-normal text-ink-mute">packs · {num(p.pieces)} pcs</span></span>
                  </div>
                  <div className="mt-1 ml-6 h-1.5 overflow-hidden rounded-full bg-paper-2">
                    <motion.div className="h-full rounded-full bg-indigo" initial={{ width: 0 }} animate={{ width: `${(p.packs / top) * 100}%` }} transition={{ duration: 0.8, delay: 0.15 + i * 0.05, ease }} />
                  </div>
                </li>
              ))}
            </ol>
            {limit && g.products.length > limit && (
              <button type="button" onClick={() => setOpen((v) => ({ ...v, [g.company]: !all }))} className="mt-2 ml-6 text-xs font-semibold text-indigo hover:underline">
                {all ? 'Show fewer' : `Show all ${g.products.length} products`}
              </button>
            )}
          </motion.li>
        );
      })}
    </motion.ol>
  );
}

function ProductSummary() {
  const since = useMemo(() => new Date(Date.now() - 30 * 86_400_000).toISOString(), []);
  const data = useBreakdown(since);
  return (
    <Card className="p-5 sm:p-6">
      <p className="label-caps">30 days · by company</p>
      <p className="mt-1 font-display text-2xl font-medium">Product summary</p>
      <div className="mt-5">
        {data.isPending ? (
          <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-8" />)}</div>
        ) : data.isError ? (
          <p className="text-sm text-ink-mute">Couldn’t load the summary. <button className="font-semibold text-indigo hover:underline" onClick={() => data.refetch()}>Try again</button></p>
        ) : !data.data.length ? (
          <p className="text-sm text-ink-mute">Each company’s products will rank here once orders come in.</p>
        ) : (
          <div className="max-h-[520px] overflow-y-auto pr-1"><CompanyRanking rows={data.data} limit={5} /></div>
        )}
      </div>
    </Card>
  );
}

function TodayOrdersSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const since = useMemo(() => istStart('day'), [open]);
  const list = useOrdersSince(since, open);
  const rows = list.data ?? [];
  const live = rows.filter((o) => o.status !== 'cancelled');
  return (
    <Sheet open={open} onClose={onClose} wide title={<span>Orders <em className="text-indigo">today</em></span>}>
      {list.isPending ? (
        <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : !rows.length ? (
        <p className="py-8 text-center text-sm text-ink-mute">No orders yet today.</p>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-3 gap-2">
            <Mini label="Orders" value={rows.length} />
            <Mini label="Packs" value={live.reduce((s, o) => s + o.items.reduce((t, i) => t + i.packs, 0), 0)} />
            <Mini label="Pieces" value={live.reduce((s, o) => s + o.total_pieces, 0)} />
          </div>
          <motion.ul variants={listParent} initial="hidden" animate="show" className="space-y-3">
            {rows.map((o) => (
              <motion.li key={o.id} variants={listChild}>
                <Link to={`/admin/orders/${o.id}`} onClick={onClose} className="block rounded-2xl border border-line bg-card p-4 transition hover:border-indigo hover:shadow-[var(--shadow-lift)]">
                  <div className="flex items-center gap-3">
                    <span className="tabular font-display font-semibold text-ink-mute">#{o.order_number}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{o.shop_name ?? o.retailer_name}{o.city && <span className="font-normal text-ink-mute"> · {o.city}</span>}</span>
                    <OrderPill status={o.status} />
                  </div>
                  <p className="mt-1 text-xs text-ink-mute">{timeOnly(o.created_at)} · {o.items.length} {o.items.length === 1 ? 'line' : 'lines'} · {num(o.total_pieces)} pcs</p>
                  <ul className="mt-2.5 space-y-1 border-t border-line pt-2.5 text-[13px]">
                    {o.items.map((it) => (
                      <li key={it.id} className="flex justify-between gap-3">
                        <span className="min-w-0 truncate"><span className="font-semibold">{it.product_name}</span> <span className="text-ink-mute">· {it.company_name} · {it.pack_label}</span></span>
                        <span className="tabular shrink-0">{num(it.packs)} × {it.pieces_per_pack}</span>
                      </li>
                    ))}
                  </ul>
                </Link>
              </motion.li>
            ))}
          </motion.ul>
        </>
      )}
    </Sheet>
  );
}

function MonthPacksSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const since = useMemo(() => istStart('month'), [open]);
  const data = useBreakdown(since, open);
  const rows = data.data ?? [];
  const month = new Date().toLocaleDateString('en-IN', { month: 'long' });
  return (
    <Sheet open={open} onClose={onClose} wide title={<span>Packs in <em className="text-indigo">{month}</em></span>}>
      {data.isPending ? (
        <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10" />)}</div>
      ) : !rows.length ? (
        <p className="py-8 text-center text-sm text-ink-mute">No packs ordered this month yet.</p>
      ) : (
        <>
          <div className="mb-5 grid grid-cols-3 gap-2">
            <Mini label="Packs" value={rows.reduce((s, r) => s + r.packs, 0)} />
            <Mini label="Pieces" value={rows.reduce((s, r) => s + r.pieces, 0)} />
            <Mini label="Companies" value={new Set(rows.map((r) => r.company_name)).size} />
          </div>
          <CompanyRanking rows={rows} />
          <p className="mt-6 text-xs text-ink-mute">Cancelled orders aren’t counted.</p>
        </>
      )}
    </Sheet>
  );
}

function RetailersSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dir = useDirectory();
  const rows = (dir.data ?? [])
    .filter((u) => u.role === 'retailer' && u.status === 'active' && u.verified_at)
    .sort((a, b) => (b.last_order_at ?? '').localeCompare(a.last_order_at ?? '') || (a.shop_name ?? a.full_name).localeCompare(b.shop_name ?? b.full_name));
  return (
    <Sheet open={open} onClose={onClose} wide title={<span>Active <em className="text-indigo">retailers</em></span>}>
      {dir.isPending ? (
        <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</div>
      ) : !rows.length ? (
        <p className="py-8 text-center text-sm text-ink-mute">No active retailers yet.</p>
      ) : (
        <>
          <div className="mb-4 grid grid-cols-3 gap-2">
            <Mini label="Retailers" value={rows.length} />
            <Mini label="Have ordered" value={rows.filter((u) => u.order_count > 0).length} />
            <Mini label="Orders" value={rows.reduce((s, u) => s + u.order_count, 0)} />
          </div>
          <motion.ul variants={listParent} initial="hidden" animate="show" className="divide-y divide-line rounded-2xl border border-line bg-card">
            {rows.map((u) => (
              <motion.li key={u.id} variants={listChild}>
                <Link to={`/admin/users/${u.id}`} onClick={onClose} className="flex items-center gap-3 px-4 py-3 text-sm transition hover:bg-paper/60">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{u.shop_name ?? u.full_name}</span>
                    <span className="block truncate text-xs text-ink-mute">{[u.shop_name ? u.full_name : null, u.city].filter(Boolean).join(' · ') || '—'}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-ink-mute">
                    <span className="tabular block font-semibold text-ink">{u.order_count} {u.order_count === 1 ? 'order' : 'orders'}</span>
                    {u.last_order_at ? `last ${relative(u.last_order_at)}` : 'no orders yet'}
                  </span>
                </Link>
              </motion.li>
            ))}
          </motion.ul>
        </>
      )}
    </Sheet>
  );
}

function Mini({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl bg-paper-2 px-3 py-2.5">
      <p className="text-[10.5px] font-semibold tracking-[0.12em] text-ink-mute uppercase">{label}</p>
      <p className="tabular mt-0.5 font-display text-xl font-medium">{num(value)}</p>
    </div>
  );
}

function DailyChart({ daily }: { daily: DashboardStats['daily'] }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...daily.map((d) => d.pieces));
  const active = hover ?? daily.length - 1;
  const cur = daily[active];

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="label-caps">Last 14 days</p>
          <p className="mt-1 font-display text-2xl font-medium">Pieces ordered</p>
        </div>
        {cur && (
          <div className="text-right">
            <p className="tabular font-display text-2xl font-medium">{num(cur.pieces)} pcs</p>
            <p className="text-xs text-ink-mute">{new Date(cur.day).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })} · {cur.orders} orders</p>
          </div>
        )}
      </div>
      <div className="mt-6 flex h-44 items-end gap-1.5 sm:gap-2" onMouseLeave={() => setHover(null)}>
        {daily.map((d, i) => (
          <button key={d.day} className="group flex h-full flex-1 flex-col justify-end" onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} aria-label={`${d.day}: ${d.pieces} pieces`}>
            <motion.div
              className={clsx('w-full rounded-t-md rounded-b-sm transition-colors', i === active ? 'bg-marigold' : 'bg-indigo/80 group-hover:bg-indigo')}
              initial={{ height: 0 }}
              animate={{ height: `${Math.max(3, (d.pieces / max) * 100)}%` }}
              transition={{ duration: 0.8, delay: i * 0.035, ease }}
            />
          </button>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[11px] text-ink-mute">
        <span>{daily[0] && new Date(daily[0].day).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</span>
        <span>Today</span>
      </div>
    </Card>
  );
}

export function Dashboard() {
  const me = useMe();
  const stats = useDashboard();
  const open = useOrders({ status: 'placed' });
  const s = stats.data;
  const [sheet, setSheet] = useState<'today' | 'month' | 'retailers' | null>(null);
  const close = useCallback(() => setSheet(null), []);

  return (
    <Page>
      <TodayOrdersSheet open={sheet === 'today'} onClose={close} />
      <MonthPacksSheet open={sheet === 'month'} onClose={close} />
      <RetailersSheet open={sheet === 'retailers'} onClose={close} />
      <PageHeader eyebrow={new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} title={<>Namaste, <em className="text-indigo">{me.full_name.split(' ')[0]}</em></>} />

      {s && s.pending_admins > 0 && (
        <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
          <Link to="/admin/users?tab=pending" className="mb-6 flex items-center gap-3 rounded-2xl border border-marigold bg-marigold-100 p-4 text-sm font-semibold text-[#6d470c]">
            <UserPlus className="size-5" />
            {s.pending_admins} admin {s.pending_admins === 1 ? 'request is' : 'requests are'} waiting for your approval
            <ArrowUpRight className="ml-auto size-4" />
          </Link>
        </motion.div>
      )}

      {!s ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-32" />)}</div>
      ) : (
        <motion.div variants={listParent} initial="hidden" animate="show" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Open orders" value={s.open_orders} format={num} tone="accent" to="/admin/orders" />
          <Stat label="Orders today" value={s.orders_today} format={num} onOpen={() => setSheet('today')} />
          <Stat label="Packs this month" value={s.month_packs} format={num} tone="dark" onOpen={() => setSheet('month')} />
          <Stat label="Active retailers" value={s.retailers} format={num} onOpen={() => setSheet('retailers')} />
        </motion.div>
      )}

      <StockGlance />

      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
        <RecentAlerts />
        <RetailerUpdates />
      </div>

      <div className="mt-6 grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        {s ? <DailyChart daily={s.daily} /> : <Skeleton className="h-72" />}

        <ProductSummary />
      </div>

      <Card className="mt-6 p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <p className="font-display text-2xl font-medium">Waiting to be packed</p>
          <Link to="/admin/orders" className="text-sm font-semibold text-indigo hover:underline">All orders →</Link>
        </div>
        {!open.data?.length ? (
          <p className="mt-4 text-sm text-ink-mute">No open orders. Nice and clear.</p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {open.data.slice(0, 6).map((o) => (
              <li key={o.id}>
                <Link to={`/admin/orders/${o.id}`} className="flex items-center gap-3 py-3 text-sm hover:text-indigo">
                  <span className="tabular w-14 font-display font-semibold text-ink-mute">#{o.order_number}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold">{o.shop_name ?? o.retailer_name}<span className="font-normal text-ink-mute"> · {relative(o.created_at)}</span></span>
                  <span className="tabular hidden font-semibold sm:block">{num(o.total_pieces)} pcs</span>
                  <OrderPill status={o.status} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </Page>
  );
}

/** Where the stock stands, each figure a way into the page that deals with it. */
function StockGlance() {
  const g = useStockGlance();
  const items = [
    { label: 'Orders ready to send', value: g.data?.ready_orders, note: g.data ? `${num(g.data.ready_packs)} pack${g.data.ready_packs === 1 ? '' : 's'} set aside` : '', to: '/admin/orders?show=ready', tone: 'text-leaf' },
    { label: 'Packs pending', value: g.data?.pending, note: 'Waiting for stock', to: '/admin/pending', tone: 'text-madder' },
    { label: 'Sizes running low', value: g.data?.low, note: 'At or under the alert', to: '/admin/stock?show=low', tone: 'text-[#8a5a10]' },
    { label: 'Sizes out of stock', value: g.data?.out, note: 'None free', to: '/admin/stock?show=out', tone: 'text-madder' },
  ];
  if (g.isError) return null; // the pages themselves say what is wrong
  return (
    <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line lg:grid-cols-4">
      {items.map((i) => (
        <Link key={i.to} to={i.to} className="group bg-card p-4 transition hover:bg-paper-2/60 sm:px-5">
          <p className="text-[13px] font-semibold text-ink-soft">{i.label}</p>
          {i.value === undefined ? <Skeleton className="mt-2 h-8 w-14" /> : <p className={clsx('tabular mt-1 font-display text-[28px] leading-none font-medium', i.value > 0 ? i.tone : 'text-ink-mute')}>{num(i.value)}</p>}
          <p className="mt-1.5 text-xs text-ink-mute group-hover:text-indigo">{i.note || '…'}</p>
        </Link>
      ))}
    </div>
  );
}

/** Latest activity for this admin: catalogue changes, orders, sign-ups. */
function RecentAlerts() {
  const me = useMe();
  const list = useNotifications(me.id);
  const navigate = useNavigate();
  const rows = list.data?.slice(0, 7) ?? [];

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="label-caps">Alerts</p>
          <p className="mt-1 font-display text-2xl font-medium">Recent activity</p>
        </div>
        <Link to="/admin/alerts" className="text-sm font-semibold text-indigo hover:underline">All alerts →</Link>
      </div>
      {list.isPending ? (
        <div className="mt-4 space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : !rows.length ? (
        <p className="mt-4 text-sm text-ink-mute">New companies, products, orders and retailers will show up here.</p>
      ) : (
        <motion.ul variants={listParent} initial="hidden" animate="show" className="mt-3 divide-y divide-line">
          {rows.map((n) => {
            const to = alertLink(n, true);
            return (
              <motion.li key={n.id} variants={listChild}>
                <button disabled={!to} onClick={() => to && navigate(to)} className="flex w-full items-start gap-3 py-3 text-left disabled:cursor-default enabled:hover:text-indigo">
                  <AlertIcon kind={n.kind} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{n.title}</span>
                    <span className="block truncate text-sm text-ink-soft">{n.body}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-ink-mute">
                    {dateTime(n.created_at)}
                    {!n.read_at && <span className="ml-1.5 inline-block size-2 rounded-full bg-marigold" />}
                  </span>
                </button>
              </motion.li>
            );
          })}
        </motion.ul>
      )}
    </Card>
  );
}

/** datetime-local value for a Date, in the admin's own time zone. */
function localInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Changes an update's words, and its time while it is still waiting to go live. */
function EditUpdate({ update: a, onClose }: { update: Announcement; onClose: () => void }) {
  const [title, setTitle] = useState(a.title);
  const [body, setBody] = useState(a.body ?? '');
  const waiting = new Date(a.publish_at).getTime() > Date.now();
  const [when, setWhen] = useState(() => localInput(new Date(a.publish_at)));
  const save = useEditAnnouncement();

  const submit = () => {
    if (!title.trim()) return toast.error('Give the update a headline');
    let publishAt: string | undefined;
    if (waiting && when !== localInput(new Date(a.publish_at))) {
      const d = new Date(when);
      if (!when || Number.isNaN(d.getTime())) return toast.error('Pick a date and time to publish');
      if (d.getTime() <= Date.now()) return toast.error('Pick a time in the future');
      publishAt = d.toISOString();
    }
    save.mutate({ id: a.id, title, body, publishAt }, { onSuccess: () => { toast.success('Update saved'); onClose(); }, onError: (e) => toast.error(friendlyError(e)) });
  };

  return (
    <Sheet open onClose={onClose} title="Edit update" footer={<Button className="w-full" loading={save.isPending} onClick={submit}>Save update</Button>}>
      <div className="space-y-4">
        <Field label="Headline" htmlFor="eu-title"><Input id="eu-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} /></Field>
        <Field label="Details (optional)" htmlFor="eu-body"><TextArea id="eu-body" value={body} maxLength={1000} onChange={(e) => setBody(e.target.value)} /></Field>
        {waiting && <Field label="Goes live on" htmlFor="eu-when"><Input id="eu-when" type="datetime-local" value={when} min={localInput(new Date())} onChange={(e) => setWhen(e.target.value)} /></Field>}
      </div>
    </Sheet>
  );
}

/** What retailers see on their home page: post now or schedule, change or delete any update. */
function RetailerUpdates() {
  const list = useAnnouncements(30);
  const post = usePostAnnouncement();
  const del = useDeleteAnnouncement();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [scheduling, setScheduling] = useState(false);
  const [when, setWhen] = useState('');
  const [removing, setRemoving] = useState<Announcement | null>(null);
  const [editing, setEditing] = useState<Announcement | null>(null);
  const [showAll, setShowAll] = useState(false);
  const [now, setNow] = useState(() => new Date().toISOString());

  // Re-check regularly so a scheduled update moves to the live list on time.
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date().toISOString()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const scheduled = (list.data ?? []).filter((a) => a.publish_at > now).sort((a, b) => a.publish_at.localeCompare(b.publish_at));
  const live = (list.data ?? []).filter((a) => a.publish_at <= now);
  const liveShown = showAll ? live : live.slice(0, 5);

  const openSchedule = () => {
    setScheduling(true);
    if (!when) {
      const d = new Date(Date.now() + 60 * 60_000);
      d.setMinutes(0, 0, 0);
      setWhen(localInput(d));
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return toast.error('Give the update a headline');
    let publishAt: string | null = null;
    if (scheduling) {
      const d = new Date(when);
      if (!when || Number.isNaN(d.getTime())) return toast.error('Pick a date and time to publish');
      if (d.getTime() <= Date.now()) return toast.error('Pick a time in the future, or post it now');
      publishAt = d.toISOString();
    }
    post.mutate({ title, body, publishAt }, {
      onSuccess: () => {
        setTitle(''); setBody(''); setScheduling(false); setWhen('');
        toast.success(publishAt ? `Scheduled for ${dateTime(publishAt)}` : 'Posted to every retailer’s home page');
      },
      onError: (err) => toast.error(friendlyError(err)),
    });
  };

  const row = (a: Announcement, isScheduled: boolean) => (
    <motion.li key={a.id} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, height: 0 }} className="flex items-start gap-3 py-3">
      {isScheduled ? <CalendarClock className="mt-0.5 size-4 shrink-0 text-marigold" /> : <Megaphone className="mt-0.5 size-4 shrink-0 text-ink-mute" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{a.title}</span>
        <span className="block text-xs text-ink-mute">
          {isScheduled ? <>Goes live {dateTime(a.publish_at)}</> : <>{a.kind === 'announcement' ? 'Posted' : 'Automatic'} · {dateTime(a.publish_at)}</>}
        </span>
      </span>
      <button onClick={() => setEditing(a)} aria-label={`Edit update: ${a.title}`} title="Edit update"
        className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-mute transition hover:bg-paper-2 hover:text-ink">
        <Pencil className="size-4" />
      </button>
      <button onClick={() => setRemoving(a)} aria-label={`Delete update: ${a.title}`} title="Delete update"
        className="grid size-8 shrink-0 place-items-center rounded-lg text-ink-mute transition hover:bg-madder-100 hover:text-madder">
        <Trash2 className="size-4" />
      </button>
    </motion.li>
  );

  return (
    <Card className="p-5 sm:p-6">
      <p className="label-caps">Retailer home page</p>
      <p className="mt-1 font-display text-2xl font-medium">Updates</p>
      <form onSubmit={submit} className="mt-4 space-y-2">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={140} placeholder="Headline, e.g. Diwali dispatch schedule" aria-label="Headline" className="h-11" />
        <TextArea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} placeholder="Details (optional)" aria-label="Details" className="min-h-16" />
        <AnimatePresence initial={false}>
          {scheduling && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
              <label htmlFor="upd-when" className="mb-1 block text-[13px] font-semibold text-ink-soft">Publish on</label>
              <div className="flex items-center gap-2">
                <Input id="upd-when" type="datetime-local" value={when} min={localInput(new Date())} onChange={(e) => setWhen(e.target.value)} className="h-11" />
                <button type="button" onClick={() => setScheduling(false)} aria-label="Post now instead" title="Post now instead" className="grid size-10 shrink-0 place-items-center rounded-lg text-ink-mute hover:bg-paper-2"><X className="size-4" /></button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!scheduling && <Button type="button" variant="ghost" size="sm" icon={<CalendarClock className="size-4" />} onClick={openSchedule}>Schedule</Button>}
          <Button type="submit" size="sm" loading={post.isPending} icon={scheduling ? <CalendarClock className="size-4" /> : <Send className="size-4" />}>
            {scheduling ? 'Schedule update' : 'Post now'}
          </Button>
        </div>
      </form>

      {scheduled.length > 0 && (
        <div className="mt-4 rounded-2xl border border-marigold/50 bg-marigold-100/40 px-3">
          <p className="label-caps pt-3">Scheduled · {scheduled.length}</p>
          <ul className="divide-y divide-line"><AnimatePresence initial={false}>{scheduled.map((a) => row(a, true))}</AnimatePresence></ul>
        </div>
      )}

      <ul className="mt-4 divide-y divide-line border-t border-line">
        <AnimatePresence initial={false}>{liveShown.map((a) => row(a, false))}</AnimatePresence>
        {list.data && live.length === 0 && <li className="py-3 text-sm text-ink-mute">Nothing live yet.</li>}
      </ul>
      {live.length > 5 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-1 text-xs font-semibold text-indigo hover:underline">
          {showAll ? 'Show fewer' : `Show all ${live.length}`}
        </button>
      )}

      {editing && <EditUpdate update={editing} onClose={() => setEditing(null)} />}
      <Confirm open={!!removing} onClose={() => setRemoving(null)} loading={del.isPending} title="Delete this update?" confirmLabel="Delete update"
        body={removing ? <>“{removing.title}” will be removed from every retailer’s home page{removing.publish_at > now ? ' and won’t be published' : ''}.</> : null}
        onConfirm={() => removing && del.mutate(removing.id, {
          onSuccess: () => { toast.success('Update deleted'); setRemoving(null); },
          onError: (e) => toast.error(friendlyError(e)),
        })} />
    </Card>
  );
}
