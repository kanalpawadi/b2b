import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowLeft, ChevronRight, ClipboardList } from 'lucide-react';
import { toast } from 'sonner';
import clsx from 'clsx';
import { useOrder, useOrders, useSetOrderStatus } from '../../lib/queries';
import { friendlyError } from '../../lib/supabase';
import { dateTime, num, packSummary, relative } from '../../lib/format';
import type { Order, OrderStatus } from '../../lib/types';
import { Button, Card, Confirm, Empty, Field, Input, OrderPill, PageHeader, Segmented, Skeleton } from '../../components/ui';
import { listChild, listParent, Page } from '../../components/motion';
import { ProductImage } from '../catalogue/Swatch';

// A shop's own orders. The office's order pages are in features/admin/office: nothing
// about stock, part deliveries, pending packs or bills belongs in this file.

type Filter = OrderStatus | 'all';

export function OrderList() {
  const [status, setStatus] = useState<Filter>('all');
  const orders = useOrders({ status });

  return (
    <Page>
      <PageHeader eyebrow="History" title={<>My <em className="text-indigo">orders</em></>} />
      <div className="mb-6">
        <Segmented id="orders" value={status} onChange={setStatus} options={[
          { value: 'all', label: 'All' }, { value: 'placed', label: 'Open' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' },
        ]} />
      </div>

      {orders.isPending ? (
        <div className="space-y-3">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
      ) : orders.isError ? (
        <Empty icon={<ClipboardList className="size-7" />} title="Couldn’t load your orders" body={friendlyError(orders.error)} action={<Button variant="outline" onClick={() => orders.refetch()}>Retry</Button>} />
      ) : !orders.data.length ? (
        <Empty icon={<ClipboardList className="size-7" />} title="No orders here" body="When you place an order it will show up here." action={<Link to="/catalogue"><Button>Start an order</Button></Link>} />
      ) : (
        <motion.ul key={status} variants={listParent} initial="hidden" animate="show" className="space-y-2.5">
          {orders.data.map((o) => <motion.li key={o.id} variants={listChild} layout><OrderRow order={o} /></motion.li>)}
        </motion.ul>
      )}
    </Page>
  );
}

function OrderRow({ order: o }: { order: Order }) {
  return (
    <Link to={`/orders/${o.id}`} className="group flex items-center gap-4 rounded-2xl border border-line bg-card p-4 transition hover:border-line-strong hover:shadow-[var(--shadow-lift)]">
      <div className={clsx('grid size-12 shrink-0 place-items-center rounded-xl font-display text-[15px] font-semibold', o.status === 'placed' ? 'bg-marigold-100 text-[#8a5a10]' : 'bg-paper-2 text-ink-soft')}>
        {o.order_number}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate font-semibold">Order #{o.order_number}</p>
          <OrderPill status={o.status} />
        </div>
        <p className="mt-0.5 truncate text-sm text-ink-mute"><span className="sm:hidden">{num(o.total_pieces)} pcs · </span>{relative(o.created_at)}</p>
      </div>
      <p className="tabular hidden font-bold sm:block">{num(o.total_pieces)} pcs</p>
      <ChevronRight className="size-5 text-ink-mute transition group-hover:translate-x-0.5" />
    </Link>
  );
}

export function OrderDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const order = useOrder(id);
  const setStatus = useSetOrderStatus();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  if (order.isPending) return <div className="space-y-4"><Skeleton className="h-10 w-48" /><Skeleton className="h-64" /></div>;
  if (!order.data) return <Empty icon={<ClipboardList className="size-7" />} title="Order not found" body="It may have been removed, or you don’t have access to it." action={<Link to="/orders"><Button variant="outline">My orders</Button></Link>} />;

  const o = order.data;
  const cancel = () => setStatus.mutate({ id: o.id, status: 'cancelled', reason }, {
    onSuccess: () => { toast.success(`Order #${o.order_number} cancelled`); setCancelling(false); setReason(''); },
    onError: (e) => { toast.error(friendlyError(e)); setCancelling(false); },
  });

  const steps = [
    { label: 'Placed', at: o.created_at, done: true, bad: false },
    o.status === 'cancelled' ? { label: 'Cancelled', at: o.cancelled_at, done: true, bad: true } : { label: 'Completed', at: o.completed_at, done: o.status === 'completed', bad: false },
  ];

  return (
    <Page>
      <button onClick={() => navigate(-1)} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink">
        <ArrowLeft className="size-4" /> Back
      </button>
      <PageHeader eyebrow={dateTime(o.created_at)} title={<>Order <span className="text-indigo">#{o.order_number}</span></>}>
        <OrderPill status={o.status} />
      </PageHeader>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-3">
          {o.items.map((it, i) => (
            <motion.div key={it.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.04 }}>
              <Card className="flex gap-3 p-3 sm:gap-4 sm:p-4">
                <ProductImage path={it.image_path} name={it.product_name} className="h-20 w-16 shrink-0" rounded="rounded-xl" />
                <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:items-start sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="label-caps truncate">{it.company_name}</p>
                    <p className="line-clamp-2 font-display text-lg leading-snug font-medium break-words">{it.product_name}</p>
                    <p className="text-sm text-ink-mute">{it.composition.length === 1 ? `Size ${it.composition[0]!.size} · pack of ${it.pieces_per_pack}` : `${it.pack_label} (${packSummary(it.composition)})`}</p>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 sm:block sm:text-right">
                    <p className="tabular font-bold">{num(it.packs)} pack{it.packs === 1 ? '' : 's'} ordered</p>
                    <p className="tabular text-xs text-ink-mute">{num(it.line_pieces)} pcs</p>
                  </div>
                </div>
              </Card>
            </motion.div>
          ))}
        </div>

        <div className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card className="p-5">
            <p className="label-caps">Packs ordered</p>
            <p className="tabular mt-1 font-display text-[34px] leading-none font-medium">{num(o.items.reduce((s, it) => s + it.packs, 0))}</p>
            <p className="mt-1.5 text-sm text-ink-mute">{num(o.total_pieces)} pieces · {num(o.items.length)} line{o.items.length === 1 ? '' : 's'}</p>
            <div className="stitch my-5" />
            <ol className="space-y-4">
              {steps.map((s, i) => (
                <li key={s.label} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.2 + i * 0.15, type: 'spring' }}
                      className={clsx('size-3 rounded-full', s.done ? (s.bad ? 'bg-madder' : 'bg-leaf') : 'border-2 border-line-strong')} />
                    {i < steps.length - 1 && <span className="mt-1 w-px flex-1 bg-line-strong" />}
                  </div>
                  <div className="-mt-1 pb-1">
                    <p className="text-sm font-semibold">{s.label}</p>
                    <p className="text-xs text-ink-mute">{s.at ? dateTime(s.at) : 'Waiting'}</p>
                  </div>
                </li>
              ))}
            </ol>
            {o.cancel_reason && <p className="mt-4 rounded-xl bg-madder-100 p-3 text-sm break-words text-madder">Reason: {o.cancel_reason}</p>}
            {o.note && <p className="mt-4 rounded-xl bg-paper-2 p-3 text-sm break-words text-ink-soft"><span className="font-semibold">Note:</span> {o.note}</p>}
          </Card>
          {o.status === 'placed' && <Button className="w-full" variant="outline" onClick={() => setCancelling(true)}>Cancel order</Button>}
        </div>
      </div>

      <Confirm open={cancelling} onClose={() => setCancelling(false)} onConfirm={cancel} loading={setStatus.isPending} tone="danger"
        title="Cancel this order?" confirmLabel="Cancel order" body="We’ll be told straight away. If you change your mind, call us or place a new order.">
        <Field label="Reason (optional)" htmlFor="reason">
          <Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Tell us why you are cancelling" />
        </Field>
      </Confirm>
    </Page>
  );
}
