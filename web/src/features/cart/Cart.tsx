import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, CheckCircle2, ShoppingBag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { cart, cartTotals, useCart } from '../../lib/cart';
import { usePlaceOrder } from '../../lib/queries';
import { friendlyError } from '../../lib/supabase';
import { num } from '../../lib/format';
import { Button, Card, Empty, PageHeader, Stepper, TextArea } from '../../components/ui';
import { ease, Page, Ticker } from '../../components/motion';
import { Burst } from '../../components/effects/pointer';
import { Scramble } from '../../components/effects/text';
import { ProductImage } from '../catalogue/Swatch';
import type { Order } from '../../lib/types';

export function Cart() {
  const { lines, note } = useCart();
  const totals = cartTotals(lines);
  const place = usePlaceOrder();
  const navigate = useNavigate();
  const [placed, setPlaced] = useState<Order | null>(null);

  const submit = () => {
    place.mutate(
      { items: lines.map((l) => ({ pack_id: l.packId, packs: l.packs })), key: cart.checkoutKey(), note },
      {
        onSuccess: (order) => {
          cart.clear();
          setPlaced(order);
        },
        onError: (e) => toast.error(friendlyError(e)),
      },
    );
  };

  if (placed) return <Placed order={placed} onView={() => navigate(`/orders/${placed.id}`)} />;

  if (!lines.length) {
    return (
      <Page>
        <PageHeader eyebrow="Cart" title="Your cart" />
        <Empty icon={<ShoppingBag className="size-7" />} title="Nothing here yet" body="Pick packs from the catalogue and they’ll gather here until you place the order." action={<Link to="/catalogue"><Button>Browse catalogue</Button></Link>} />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader eyebrow="Cart" title={<>Review your <em className="text-indigo">order</em></>} />
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <ul className="space-y-3">
          <AnimatePresence initial={false}>
            {lines.map((l) => (
              <motion.li key={l.packId} layout exit={{ opacity: 0, x: -40, height: 0, marginTop: 0 }} transition={{ duration: 0.3, ease }}>
                <Card className="flex gap-4 p-3 sm:p-4">
                  <ProductImage path={l.imagePath} name={l.productName} className="h-24 w-20 shrink-0 sm:h-28 sm:w-24" rounded="rounded-xl" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="label-caps truncate">{l.companyName}</p>
                        <p className="truncate font-display text-lg font-medium">{l.productName}</p>
                        <p className="text-sm text-ink-mute">{l.packLabel.startsWith('Size ') ? `${l.packLabel} · pack of ${l.piecesPerPack}` : `${l.packLabel} · ${l.packSummary}`}</p>
                      </div>
                      <button onClick={() => cart.remove(l.packId)} aria-label="Remove" className="tap grid size-9 shrink-0 place-items-center rounded-full text-ink-mute hover:bg-madder-100 hover:text-madder">
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                    <div className="mt-auto flex items-end justify-between gap-2 pt-2">
                      <Stepper size="sm" value={l.packs} min={1} onChange={(n) => cart.setPacks(l.packId, n)} />
                      <div className="text-right">
                        <p className="tabular font-bold">{num(l.packs * l.piecesPerPack)} pcs</p>
                        <p className="tabular text-xs text-ink-mute">{num(l.packs)} pack{l.packs === 1 ? '' : 's'} × {l.piecesPerPack}</p>
                      </div>
                    </div>
                  </div>
                </Card>
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>

        <div className="lg:sticky lg:top-24 lg:self-start">
          <Card className="overflow-hidden">
            <div className="weave grain relative p-5 text-paper">
              <p className="relative text-[11px] font-semibold tracking-[0.16em] text-paper/60 uppercase">Total packs</p>
              <p className="relative mt-1 font-display text-[40px] leading-none font-medium"><Ticker value={totals.packs} format={num} /></p>
              <p className="relative mt-2 text-sm text-paper/70">{num(totals.pieces)} pieces · {num(lines.length)} line{lines.length === 1 ? '' : 's'}</p>
            </div>
            <div className="space-y-4 p-5">
              <div>
                <label htmlFor="note" className="mb-1.5 block text-[13px] font-semibold text-ink-soft">Note for the office (optional)</label>
                <TextArea id="note" value={note} onChange={(e) => cart.setNote(e.target.value)} placeholder="Delivery timing, transport, colours…" maxLength={500} />
              </div>
              <p className="text-[12.5px] leading-relaxed text-ink-mute">Mukesh Sales receives your order straight away. You can follow it under Orders.</p>
              <Button size="lg" className="w-full" onClick={submit} loading={place.isPending}>
                Place order <ArrowRight className="size-4" />
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </Page>
  );
}

function Placed({ order, onView }: { order: Order; onView: () => void }) {
  return (
    <div className="grid min-h-[60dvh] place-items-center">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease }} className="text-center">
        <motion.div initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 16, delay: 0.1 }} className="relative mx-auto mb-6 grid size-24 place-items-center rounded-full bg-leaf text-white shadow-[var(--shadow-pop)]">
          <Burst />
          <CheckCircle2 className="size-12" />
        </motion.div>
        <p className="label-caps"><Scramble text={`Order #${order.order_number}`} /></p>
        <h1 className="mt-2 text-[40px] leading-tight font-medium">Order <em className="text-indigo">placed.</em></h1>
        <p className="mx-auto mt-3 max-w-sm text-ink-soft">Mukesh Sales has your order of {num(order.total_pieces)} pieces. We’ll let you know when it’s completed.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-2">
          <Button onClick={onView}>View order</Button>
          <Link to="/catalogue"><Button variant="outline">Keep shopping</Button></Link>
        </div>
      </motion.div>
    </div>
  );
}
