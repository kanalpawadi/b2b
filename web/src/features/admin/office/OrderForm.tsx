import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import clsx from 'clsx';
import { ClipboardList, PackagePlus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useOrder } from '../../../lib/queries';
import { useCreateManualOrder, useEditOrder, useOrderOffice, useStock, type ItemCount, type OrderOffice, type PackCount, type StockRow } from '../../../lib/officeQueries';
import { packs } from '../../../lib/stock';
import { friendlyError } from '../../../lib/supabase';
import { num } from '../../../lib/format';
import { compareSizes } from '../../../lib/sizes';
import type { OrderWithItems } from '../../../lib/types';
import { Button, Card, Empty, PageHeader, Skeleton, TextArea } from '../../../components/ui';
import { Breadcrumbs } from '../../../components/Breadcrumbs';
import { Page } from '../../../components/motion';
import { ProductImage } from '../../catalogue/Swatch';
import { NO_SHOP, PackBox, ProductPicker, ShopPicker, shopProblem, type ShopChoice } from './parts';

/** One size of one design: a line already on the order, or a size that could be added. */
interface Cell { key: string; itemId: string | null; packId: string | null; size: string; pieces: number; sent: number }
interface Design { key: string; productId: string | null; name: string; company: string; image: string | null; cells: Cell[] }

function fromOrder(o: OrderWithItems, office: OrderOffice): { designs: Design[]; typed: Record<string, string> } {
  const m = new Map<string, Design>();
  const typed: Record<string, string> = {};
  for (const i of o.items) {
    const key = i.product_id ?? `${i.company_name}|${i.product_name}`;
    let d = m.get(key);
    if (!d) m.set(key, d = { key, productId: i.product_id, name: i.product_name, company: i.company_name, image: i.image_path, cells: [] });
    d.cells.push({ key: i.id, itemId: i.id, packId: i.pack_id, size: i.pack_label, pieces: i.pieces_per_pack, sent: office.supply.get(i.id)?.sent ?? 0 });
    typed[i.id] = String(i.packs);
  }
  return { designs: [...m.values()], typed };
}

const shopFrom = (o: OrderWithItems): ShopChoice => ({
  mode: o.retailer_id ? 'registered' : 'typed', retailerId: o.retailer_id, shop_name: o.shop_name ?? '', name: o.retailer_name === o.shop_name ? '' : o.retailer_name,
  phone: (o.retailer_phone ?? '').replace(/\D/g, '').replace(/^91(?=\d{10}$)/, ''), city: o.city ?? '',
});

export function NewOrder() {
  return <OrderForm />;
}

export function EditOrder() {
  const { id } = useParams();
  const order = useOrder(id);
  const office = useOrderOffice(id);
  if (order.data && office.data) return <OrderForm key={id} order={order.data} office={office.data} />;
  if (order.isError || office.isError) return <Empty icon={<ClipboardList className="size-7" />} title="Couldn’t load this order" body={friendlyError(order.error ?? office.error)} />;
  return <div className="space-y-4"><Skeleton className="h-10 w-48" /><Skeleton className="h-64" /></div>;
}

/** Writes an order for a shop, or changes any part of one that exists. */
function OrderForm({ order, office }: { order?: OrderWithItems; office?: OrderOffice }) {
  const navigate = useNavigate();
  const stock = useStock(null);
  // What was on the order when the page opened. A background refresh must not undo what has been typed.
  const [start] = useState(() => (order && office ? fromOrder(order, office) : { designs: [] as Design[], typed: {} as Record<string, string> }));
  const [added, setAdded] = useState<Design[]>([]);
  const [gone, setGone] = useState<Set<string>>(new Set());
  const [typed, setTyped] = useState(start.typed);
  const [shop, setShop] = useState<ShopChoice>(order ? shopFrom(order) : NO_SHOP);
  const [note, setNote] = useState(order?.note ?? '');
  const key = useRef(crypto.randomUUID()); // a double tap must not make two orders
  const create = useCreateManualOrder();
  const edit = useEditOrder();
  const busy = create.isPending || edit.isPending;

  const levels = useMemo(() => {
    const m = new Map<string, StockRow[]>();
    for (const r of stock.data ?? []) if (r.live) m.set(r.product_id, [...(m.get(r.product_id) ?? []), r]);
    return m;
  }, [stock.data]);
  const freeOf = useMemo(() => new Map((stock.data ?? []).map((r) => [r.pack_id, r.free])), [stock.data]);

  // Every size a design comes in, whether it is on the order yet or not.
  const designs = [...start.designs, ...added].filter((d) => !gone.has(d.key)).map((d) => {
    const have = new Set(d.cells.map((c) => c.packId));
    const more = (d.productId ? levels.get(d.productId) ?? [] : []).filter((r) => !have.has(r.pack_id)).map((r): Cell => ({ key: r.pack_id, itemId: null, packId: r.pack_id, size: r.size, pieces: r.pieces, sent: 0 }));
    const cells = [...d.cells, ...more];
    return { ...d, cells: cells.sort((a, b) => compareSizes(a.size, b.size)) };
  });
  const filled = designs.flatMap((d) => d.cells.map((c) => ({ ...c, name: d.name, n: Number(typed[c.key] || 0) }))).filter((c) => c.n > 0);
  const total = filled.reduce((s, c) => s + c.n, 0);

  const pick = (sizes: StockRow[]) => {
    const s = sizes[0]!;
    if (designs.some((d) => d.productId === s.product_id)) return toast.message(`${s.product_name} is already on this order`);
    const old = start.designs.find((d) => d.productId === s.product_id);
    if (old) setGone((g) => { const n = new Set(g); n.delete(old.key); return n; });
    else setAdded((a) => [...a, { key: s.product_id, productId: s.product_id, name: s.product_name, company: s.company_name, image: s.image_path, cells: [] }]);
  };
  const drop = (d: Design) => {
    const sent = d.cells.reduce((s, c) => s + c.sent, 0);
    if (sent) return toast.error(`${packs(sent)} of this have been sent. Correct the delivery first.`);
    if (added.some((a) => a.key === d.key)) setAdded(added.filter((a) => a.key !== d.key));
    else setGone(new Set(gone).add(d.key));
    setTyped((t) => Object.fromEntries(Object.entries(t).filter(([k]) => !d.cells.some((c) => c.key === k))));
  };

  const save = async () => {
    const problem = shopProblem(shop);
    if (problem) return toast.error(problem);
    if (!filled.length) return toast.error(order ? 'An order needs at least one item. To drop it, cancel or delete it.' : 'Add a product and its packs');
    if (filled.length > 200) return toast.error('An order can have up to 200 lines');
    const over = filled.find((c) => c.n > 9999);
    if (over) return toast.error(`${over.name}, size ${over.size}: up to 9,999 packs`);
    const short = designs.flatMap((d) => d.cells.map((c) => ({ ...c, name: d.name }))).find((c) => Number(typed[c.key] || 0) < c.sent);
    if (short) return toast.error(`${short.name}, size ${short.size}: ${packs(short.sent)} already sent. Correct the delivery before going below that.`);

    const items = filled.map((c): PackCount | ItemCount => (c.itemId ? { item_id: c.itemId, packs: c.n } : { pack_id: c.packId!, packs: c.n }));
    const input = { items, note, retailerId: shop.mode === 'registered' ? shop.retailerId : null, shop: shop.mode === 'typed' ? { shop_name: shop.shop_name, name: shop.name, phone: shop.phone, city: shop.city } : null };
    try {
      const o = order ? await edit.mutateAsync({ ...input, id: order.id }) : await create.mutateAsync({ ...input, key: key.current });
      toast.success(order ? `Order #${o.order_number} saved` : `Order #${o.order_number} placed for ${o.shop_name}`);
      navigate(`/admin/orders/${o.id}`, { replace: true });
    } catch (e) { toast.error(friendlyError(e)); }
  };

  return (
    <Page>
      <Breadcrumbs back={order ? `/admin/orders/${order.id}` : '/admin/orders'} items={[{ label: 'Orders', to: '/admin/orders' }, ...(order ? [{ label: `#${order.order_number}`, to: `/admin/orders/${order.id}` }, { label: 'Edit' }] : [{ label: 'New order' }])]} />
      <PageHeader eyebrow={order ? 'Edit' : 'Manual order'} title={order ? <>Order <span className="text-indigo">#{order.order_number}</span></> : <>Write an <em className="text-indigo">order</em></>} />
      {order?.status === 'completed' && <p className="mb-5 rounded-2xl border border-marigold bg-marigold-100/60 p-4 text-sm">This order is completed. Adding packs opens it again.</p>}
      {order?.status === 'cancelled' && <p className="mb-5 rounded-2xl border border-line bg-paper-2 p-4 text-sm">This order is cancelled. Changes are saved, but no stock is set aside until you reopen it.</p>}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          <Card className="p-4 sm:p-5">
            <p className="label-caps mb-3">Add a product</p>
            <ProductPicker onPick={pick} />
          </Card>
          {!designs.length && <p className="rounded-2xl border border-dashed border-line-strong px-5 py-10 text-center text-sm text-ink-mute"><PackagePlus className="mx-auto mb-2 size-6" />Search for a product above, then enter the packs for each size.</p>}
          {designs.map((d) => (
            <Card key={d.key} className="p-4 sm:p-5">
              <div className="flex items-center gap-3">
                <ProductImage path={d.image} name={d.name} className="size-14 shrink-0" rounded="rounded-xl" />
                <div className="min-w-0 flex-1"><p className="label-caps truncate">{d.company}</p><p className="font-display text-lg leading-snug font-medium break-words">{d.name}</p></div>
                <button type="button" onClick={() => drop(d)} aria-label={`Remove ${d.name}`} title="Remove from the order" className="grid size-10 shrink-0 place-items-center rounded-full text-ink-mute hover:bg-madder-100 hover:text-madder"><Trash2 className="size-4" /></button>
              </div>
              <ul className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-3">
                {d.cells.map((c) => {
                  const n = Number(typed[c.key] || 0);
                  const free = c.packId ? freeOf.get(c.packId) : undefined;
                  const short = !c.itemId && typeof free === 'number' ? Math.max(0, n - Math.max(0, free)) : 0;
                  return (
                    <li key={c.key} className={clsx('flex flex-col items-center rounded-2xl border p-2.5 text-center', n ? 'border-indigo/40 bg-indigo-100/40' : 'border-line')}>
                      <span className="mb-1.5 font-display font-medium">{c.size}</span>
                      <PackBox label={`${d.name} size ${c.size}`} value={typed[c.key] ?? ''} placeholder="0" invalid={n < c.sent} onChange={(v) => setTyped((t) => ({ ...t, [c.key]: v }))} />
                      <span className={clsx('tabular mt-1.5 text-[11px]', short > 0 ? 'font-semibold text-madder' : 'text-ink-mute')}>{short > 0 ? `${num(short)} will wait` : c.sent > 0 ? `${num(c.sent)} sent` : free === undefined || free === null ? 'not counted' : `${num(free)} free`}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          ))}
        </div>

        <div className="space-y-4 lg:sticky lg:top-8">
          <Card className="p-4 sm:p-5"><p className="label-caps mb-3">Shop</p><ShopPicker value={shop} onChange={setShop} /></Card>
          <Card className="p-4 sm:p-5">
            <label htmlFor="o-note" className="label-caps mb-3 block">Note</label>
            <TextArea id="o-note" value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Delivery timing, transport…" />
            <p className="mt-1.5 text-xs text-ink-mute">The shop can see this note.</p>
          </Card>
          <div className="weave grain relative overflow-hidden rounded-[var(--radius-card)] p-5 text-paper">
            <p className="relative text-[11px] font-semibold tracking-[0.14em] text-paper/60 uppercase">Total packs</p>
            <p className="tabular relative mt-1 font-display text-[38px] leading-none font-medium">{num(total)}</p>
            <p className="tabular relative mt-1.5 text-sm text-paper/70">{num(filled.reduce((s, c) => s + c.n * c.pieces, 0))} pieces · {num(filled.length)} line{filled.length === 1 ? '' : 's'}</p>
            <Button variant="accent" className="relative mt-4 w-full" loading={busy} onClick={save}>{order ? 'Save changes' : 'Place order'}</Button>
          </div>
        </div>
      </div>
    </Page>
  );
}
