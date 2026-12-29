import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import clsx from 'clsx';
import { ChevronRight, ClipboardList, Plus } from 'lucide-react';
import { useOrders } from '../../../lib/queries';
import { useOpenSupply, type OrderSupply } from '../../../lib/officeQueries';
import { friendlyError } from '../../../lib/supabase';
import { num, relative } from '../../../lib/format';
import type { Order, OrderStatus } from '../../../lib/types';
import { Button, Empty, OrderPill, PageHeader, Segmented, Skeleton } from '../../../components/ui';
import { listChild, listParent, Page } from '../../../components/motion';
import { SearchBox, Tag } from './parts';

type Tab = OrderStatus | 'all' | 'ready';
const TABS: { value: Tab; label: string }[] = [
  { value: 'placed', label: 'Open' }, { value: 'ready', label: 'Ready to send' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }, { value: 'all', label: 'All' },
];

export function OrderBoard() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.find((t) => t.value === params.get('show'))?.value ?? 'placed';
  const [search, setSearch] = useState('');
  const orders = useOrders({ status: tab === 'ready' ? 'placed' : tab, search });
  const supply = useOpenSupply();
  const rows = (orders.data ?? []).filter((o) => tab !== 'ready' || (supply.data?.get(o.id)?.set_aside ?? 0) > 0);
  const pick = (v: Tab) => setParams(v === 'placed' ? {} : { show: v }, { replace: true });

  return (
    <Page>
      <PageHeader eyebrow="Orders" title={<>Order <em className="text-indigo">board</em></>}>
        <Link to="/admin/orders/new"><Button icon={<Plus className="size-4" />}>New order</Button></Link>
      </PageHeader>
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Segmented id="admin-orders" value={tab} onChange={pick} options={TABS} />
        <SearchBox value={search} onChange={setSearch} placeholder="Shop, city or order no." className="w-full sm:w-72" />
      </div>
      {orders.isPending ? (
        <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : orders.isError ? (
        <Empty icon={<ClipboardList className="size-7" />} title="Couldn’t load the orders" body={friendlyError(orders.error)} action={<Button variant="outline" onClick={() => orders.refetch()}>Retry</Button>} />
      ) : !rows.length ? (
        <Empty icon={<ClipboardList className="size-7" />} title={tab === 'ready' && !search ? 'Nothing is ready to send' : 'No orders here'} body={search ? 'Try another shop, city or order number.' : tab === 'ready' ? 'Orders show up here once packs are set aside for them.' : 'Orders appear the moment a retailer places one.'} />
      ) : (
        <motion.ul key={tab} variants={listParent} initial="hidden" animate="show" className="space-y-2.5">
          {rows.map((o) => <motion.li key={o.id} variants={listChild}><Row o={o} s={o.status === 'placed' ? supply.data?.get(o.id) : undefined} /></motion.li>)}
        </motion.ul>
      )}
      {orders.data?.length === 200 && <p className="mt-4 text-center text-xs text-ink-mute">The latest 200. Search by shop or order number for older ones.</p>}
    </Page>
  );
}

function Row({ o, s }: { o: Order; s?: OrderSupply }) {
  return (
    <Link to={`/admin/orders/${o.id}`} className="group flex items-center gap-4 rounded-2xl border border-line bg-card p-4 transition hover:border-line-strong hover:shadow-[var(--shadow-lift)]">
      <div className={clsx('grid size-12 shrink-0 place-items-center rounded-xl font-display text-[15px] font-semibold', o.status === 'placed' ? 'bg-marigold-100 text-[#8a5a10]' : 'bg-paper-2 text-ink-soft')}>{o.order_number}</div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="w-full truncate font-semibold sm:w-auto">{o.shop_name ?? o.retailer_name}</p>
          {o.status !== 'placed' && <OrderPill status={o.status} />}
          {s && s.sent > 0 && <Tag className="bg-indigo-100 text-indigo">Part sent</Tag>}
          {s && s.set_aside > 0 && <Tag className="bg-leaf-100 text-leaf">{num(s.set_aside)} ready</Tag>}
          {s && s.pending > 0 && <Tag className="bg-madder-100 text-madder">{num(s.pending)} pending</Tag>}
        </div>
        <p className="mt-0.5 truncate text-sm text-ink-mute">{o.city ? `${o.city} · ` : ''}<span className="sm:hidden">{num(o.total_pieces)} pcs · </span>{relative(o.created_at)}{!o.retailer_id && ' · not on the app'}</p>
      </div>
      <p className="tabular hidden shrink-0 font-bold sm:block">{num(o.total_pieces)} pcs</p>
      <ChevronRight className="size-5 shrink-0 text-ink-mute transition group-hover:translate-x-0.5" />
    </Link>
  );
}
