import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft, ClipboardList, Pencil, Phone, RotateCcw, SlidersHorizontal, Trash2, Truck } from 'lucide-react';
import { useDeleteOrder, useOrder, useSetOrderStatus } from '../../../lib/queries';
import { useCloseRest, useOrderOffice, useReopenOrder, useSendReady, type Dispatch, type SupplyLine } from '../../../lib/officeQueries';
import { packs } from '../../../lib/stock';
import { friendlyError } from '../../../lib/supabase';
import { dateTime, displayPhone, num, packSummary } from '../../../lib/format';
import type { OrderItem } from '../../../lib/types';
import { Button, Card, Confirm, Empty, OrderPill, PageHeader, Skeleton } from '../../../components/ui';
import { Page } from '../../../components/motion';
import { ProductImage } from '../../catalogue/Swatch';
import { DownloadButtons } from '../../documents/DownloadButtons';
import { loadBill } from '../../orders/bill/data';
import { attempt, ReasonField, Tag } from './parts';
import { CorrectSheet, PacksSheet } from './OrderSheets';

type Ask = 'close' | 'cancel' | 'reopen' | 'delete' | null;

/** One order as the office sees it: where every pack is, each delivery, and what was changed. */
export function OrderPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const order = useOrder(id);
  const office = useOrderOffice(id);
  const send = useSendReady();
  const closeRest = useCloseRest();
  const reopen = useReopenOrder();
  const setStatus = useSetOrderStatus();
  const del = useDeleteOrder();
  const [ask, setAsk] = useState<Ask>(null);
  const [reason, setReason] = useState('');
  const [moving, setMoving] = useState<OrderItem | null>(null);
  const [correcting, setCorrecting] = useState<Dispatch | null>(null);

  if (order.isPending || office.isPending) return <div className="space-y-4"><Skeleton className="h-10 w-48" /><Skeleton className="h-28" /><Skeleton className="h-64" /></div>;
  if (!order.data || !office.data) {
    const missing = (order.error as { code?: string } | null)?.code === 'PGRST116';
    return <Empty icon={<ClipboardList className="size-7" />} title={missing ? 'Order not found' : 'Couldn’t load this order'} body={missing ? 'It may have been deleted.' : friendlyError(order.error ?? office.error)}
      action={missing ? <Link to="/admin/orders"><Button variant="outline">All orders</Button></Link> : <Button variant="outline" onClick={() => { order.refetch(); office.refetch(); }}>Retry</Button>} />;
  }

  const o = order.data;
  const { supply, dispatches, events } = office.data;
  const lines = [...supply.values()];
  const total = (k: 'ordered' | 'set_aside' | 'sent' | 'closed' | 'pending') => lines.reduce((s, l) => s + l[k], 0);
  const t = { ordered: total('ordered'), ready: total('set_aside'), sent: total('sent'), closed: total('closed'), pending: total('pending') };
  const open = o.status === 'placed';
  const openAsk = (a: Ask) => { setReason(''); setAsk(a); };

  const run = async () => {
    const label = `Order #${o.order_number}`;
    const ok = ask === 'close' ? await attempt(closeRest.mutateAsync({ id: o.id, reason }), `${label} completed`)
      : ask === 'cancel' ? await attempt(setStatus.mutateAsync({ id: o.id, status: 'cancelled', reason }), `${label} cancelled`)
        : ask === 'reopen' ? await attempt(reopen.mutateAsync(o.id), `${label} is open again`)
          : await attempt(del.mutateAsync(o.id), `${label} deleted`);
    if (!ok) return;
    if (ask === 'delete') navigate('/admin/orders', { replace: true });
    setAsk(null);
  };
  const sendReady = () => attempt(send.mutateAsync(o.id), (r) => `Delivery ${r.number}: ${packs(r.packs)} sent${r.completed ? '. Order completed' : ''}`);

  const ASKS: Record<Exclude<Ask, null>, { title: string; body: string; button: string; tone: 'danger' | 'primary'; ideas?: string[] }> = {
    close: { title: 'Close the rest of this order?', button: t.ready ? 'Send and complete' : 'Complete order', tone: 'primary', ideas: ['Company stopped making it', 'Shop no longer wants it'],
      body: `${t.ready ? `${packs(t.ready)} ready will be sent. ` : ''}${packs(t.pending)} pending will be dropped and the order completes. The shop only sees “Completed”, so tell them what was dropped.` },
    cancel: { title: 'Cancel this order?', button: 'Cancel order', tone: 'danger', ideas: ['Ordered twice', 'Design discontinued', 'Shop asked to cancel'], body: 'Packs set aside for it go to other orders. The shop is told, with your reason. You can reopen it later.' },
    reopen: { title: 'Open this order again?', button: 'Reopen order', tone: 'primary', body: `Packs that weren’t sent are wanted again: free ones are set aside and the rest is pending.${o.retailer_id ? ' The shop is told the order is open again.' : ''}` },
    delete: { title: `Delete order #${o.order_number}?`, button: 'Delete order', tone: 'danger', body: `This removes the order for good, from the board, the shop’s history and the totals. Packs set aside go back; packs already sent don’t.${t.sent ? '' : ' To keep a record, cancel it instead.'}` },
  };
  const asking = ask && ASKS[ask];

  return (
    <Page>
      <button onClick={() => navigate('/admin/orders')} className="mb-4 inline-flex items-center gap-1.5 text-sm font-semibold text-ink-soft hover:text-ink"><ArrowLeft className="size-4" /> All orders</button>
      <PageHeader eyebrow={dateTime(o.created_at)} title={<>Order <span className="text-indigo">#{o.order_number}</span></>}>
        <div className="flex flex-wrap items-center gap-2">
          <OrderPill status={o.status} />
          {open && t.sent > 0 && <Tag className="bg-indigo-100 text-indigo">Part sent</Tag>}
          <DownloadButtons name="Bill" bill={() => loadBill(o.id)} />
          <Link to={`/admin/orders/${o.id}/edit`}><Button size="sm" icon={<Pencil className="size-4" />}>Edit order</Button></Link>
        </div>
      </PageHeader>

      <div className="mb-6 grid grid-cols-2 gap-px overflow-hidden rounded-[var(--radius-card)] border border-line bg-line sm:grid-cols-4">
        {([['Ordered', t.ordered, ''], ['Sent', t.sent, 'text-indigo'], ['Ready to send', t.ready, 'text-leaf'], [open ? 'Pending' : 'Not sent', open ? t.pending : t.closed, 'text-madder']] as const).map(([k, v, tone]) => (
          <div key={k} className="bg-card p-4"><p className="text-[11px] font-semibold tracking-[0.1em] text-ink-mute uppercase">{k}</p><p className={clsx('tabular mt-1 font-display text-[28px] leading-none font-medium', v > 0 && tone)}>{num(v)}</p></div>
        ))}
      </div>

      {open && (
        <Card className={clsx('mb-6 flex flex-wrap items-center gap-3 p-4', t.ready > 0 && 'border-leaf bg-leaf-100/50')}>
          <p className="min-w-0 flex-1 basis-56 text-sm">
            {t.ready > 0 ? <><b>{packs(t.ready)}</b> set aside and ready. {t.pending ? `${packs(t.pending)} will stay pending.` : 'That is the whole order, so sending completes it.'}</>
              : t.pending > 0 ? <>Nothing is ready yet. <b>{packs(t.pending)}</b> waiting for stock, on the <Link to={`/admin/pending?q=%23${o.order_number}`} className="font-semibold text-indigo hover:underline">Pending list</Link>.</> : 'Everything on this order has been sent.'}
          </p>
          {(t.pending > 0 && t.ready + t.sent > 0) && <Button variant="outline" size="sm" onClick={() => openAsk('close')}>Close the rest</Button>}
          {(t.ready > 0 || t.pending === 0) && <Button size="sm" loading={send.isPending} icon={<Truck className="size-4" />} onClick={sendReady}>{t.ready > 0 ? 'Send ready items' : 'Complete order'}</Button>}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-3">
          {o.items.map((it) => <Line key={it.id} it={it} s={supply.get(it.id)} open={open} onMove={() => setMoving(it)} />)}

          {dispatches.length > 0 && (
            <section className="pt-5">
              <h2 className="mb-3 text-2xl font-medium">Deliveries</h2>
              <ul className="space-y-3">
                {dispatches.map((d) => (
                  <li key={d.id}>
                    <Card className="p-4">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                        <div className="min-w-0 flex-1 basis-44">
                          <p className="font-semibold">Delivery {d.number} <span className="tabular font-normal text-ink-mute">· {packs(d.lines.reduce((s, l) => s + l.packs, 0))}</span></p>
                          <p className="text-xs text-ink-mute">{dateTime(d.sent_at)}</p>
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => setCorrecting(d)}>Correct</Button>
                        <DownloadButtons name="Dispatch bill" bill={() => loadBill(o.id, d.id)} />
                      </div>
                      <ul className="tabular mt-3 space-y-1 border-t border-line pt-3 text-[13px]">
                        {o.items.map((it) => { const l = d.lines.find((x) => x.order_item_id === it.id); return l && <li key={it.id} className="flex justify-between gap-3"><span className="min-w-0 truncate"><b>{it.product_name}</b> <span className="text-ink-mute">· size {it.pack_label}</span></span><span className="shrink-0">{packs(l.packs)}</span></li>; })}
                      </ul>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {events.length > 0 && (
            <section className="pt-5">
              <h2 className="mb-3 text-2xl font-medium">History</h2>
              <ol className="space-y-3 border-l-2 border-line pl-4 text-sm">
                {events.map((e) => <li key={e.id} className="relative before:absolute before:top-1.5 before:-left-[21px] before:size-2 before:rounded-full before:bg-line-strong"><p className="break-words">{e.summary}</p><p className="text-xs text-ink-mute">{dateTime(e.created_at)}{e.actor_name && ` · ${e.actor_name}`}</p></li>)}
              </ol>
            </section>
          )}
        </div>

        <div className="space-y-4 lg:sticky lg:top-8 lg:self-start">
          <Card className="p-5">
            <p className="label-caps mb-2">Shop</p>
            <p className="font-display text-xl font-medium break-words">{o.shop_name ?? o.retailer_name}</p>
            <p className="text-sm text-ink-soft">{[o.retailer_name !== o.shop_name && o.retailer_name, o.city].filter(Boolean).join(' · ')}</p>
            {o.retailer_phone && <a href={`tel:+${o.retailer_phone.replace(/\D/g, '')}`} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-indigo hover:underline"><Phone className="size-4" /> {displayPhone(o.retailer_phone)}</a>}
            {o.retailer_id ? <Link to={`/admin/users/${o.retailer_id}`} className="mt-1 block text-sm font-semibold text-ink-soft hover:text-indigo">View shop →</Link> : <p className="mt-2 text-xs text-ink-mute">Not on the app, so they can’t see this order.</p>}
            <div className="stitch my-4" />
            <p className="tabular text-sm text-ink-soft">{num(o.total_pieces)} pieces · {num(o.items.length)} line{o.items.length === 1 ? '' : 's'}</p>
            {o.completed_at && <p className="mt-1 text-sm text-ink-soft">Completed {dateTime(o.completed_at)}</p>}
            {o.cancelled_at && <p className="mt-1 text-sm text-madder">Cancelled {dateTime(o.cancelled_at)}{o.cancel_reason && `: ${o.cancel_reason}`}</p>}
            {o.note && <p className="mt-3 rounded-xl bg-paper-2 p-3 text-sm break-words text-ink-soft"><span className="font-semibold">Note:</span> {o.note}</p>}
          </Card>
          <div className="flex flex-col gap-1">
            {open && t.sent === 0 && <Button variant="outline" onClick={() => openAsk('cancel')}>Cancel order</Button>}
            {!open && <Button variant="outline" icon={<RotateCcw className="size-4" />} onClick={() => openAsk('reopen')}>Reopen order</Button>}
            <Button variant="ghost" className="text-madder" icon={<Trash2 className="size-4" />} onClick={() => openAsk('delete')}>Delete order</Button>
          </div>
        </div>
      </div>

      {moving && supply.get(moving.id) && <PacksSheet item={moving} line={supply.get(moving.id)!} onClose={() => setMoving(null)} />}
      {correcting && <CorrectSheet dispatch={correcting} items={o.items} supply={supply} onClose={() => setCorrecting(null)} />}
      <Confirm open={Boolean(ask)} onClose={() => setAsk(null)} onConfirm={run} loading={closeRest.isPending || setStatus.isPending || reopen.isPending || del.isPending}
        tone={asking?.tone ?? 'primary'} title={asking?.title ?? ''} body={asking?.body ?? ''} confirmLabel={asking?.button ?? ''}>
        {asking?.ideas && <ReasonField value={reason} onChange={setReason} ideas={asking.ideas} />}
      </Confirm>
    </Page>
  );
}

function Line({ it, s, open, onMove }: { it: OrderItem; s?: SupplyLine; open: boolean; onMove: () => void }) {
  return (
    <Card className="flex gap-3 p-3 sm:gap-4 sm:p-4">
      <ProductImage path={it.image_path} name={it.product_name} className="h-20 w-16 shrink-0" rounded="rounded-xl" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="label-caps truncate">{it.company_name}</p>
            <p className="line-clamp-2 font-display text-lg leading-snug font-medium break-words">{it.product_name}</p>
            <p className="text-sm text-ink-mute">{it.composition.length === 1 ? `Size ${it.composition[0]!.size} · pack of ${it.pieces_per_pack}` : `${it.pack_label} (${packSummary(it.composition)})`}</p>
          </div>
          <p className="tabular shrink-0 text-right"><span className="block font-bold">{packs(it.packs)}</span><span className="block text-xs text-ink-mute">{num(it.line_pieces)} pcs</span></p>
        </div>
        {s && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            {s.sent > 0 && <Tag className="bg-indigo-100 text-indigo">{num(s.sent)} sent</Tag>}
            {s.set_aside > 0 && <Tag className="bg-leaf-100 text-leaf">{num(s.set_aside)} ready</Tag>}
            {s.pending > 0 && <Tag className="bg-madder-100 text-madder">{num(s.pending)} pending</Tag>}
            {s.closed > 0 && <Tag className="bg-paper-2 text-ink-mute">{num(s.closed)} {open ? 'closed' : 'not sent'}</Tag>}
            {open && s.hold && <Tag className="bg-marigold-100 text-[#8a5a10]">On hold</Tag>}
            {open && !s.tracked && <span className="text-xs text-ink-mute">Size not counted yet</span>}
            {open && s.tracked && s.set_aside + s.pending > 0 && <button onClick={onMove} className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-full px-2 text-xs font-semibold text-ink-soft hover:text-indigo"><SlidersHorizontal className="size-3.5" /> Move packs</button>}
          </div>
        )}
        {s?.note && <p className="mt-1.5 text-xs text-ink-soft">“{s.note}”</p>}
      </div>
    </Card>
  );
}
