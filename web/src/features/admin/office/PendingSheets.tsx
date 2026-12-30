import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, PackagePlus, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import {
  useCloseEntry, useEntriesToOrder, useSaveEntry, useSetPending, useSetTotal, useTotalPreview, type MasterRow, type PendingRow, type StockRow,
} from '../../../lib/officeQueries';
import { packs, shopKey } from '../../../lib/stock';
import { friendlyError } from '../../../lib/supabase';
import { dateTime, num, relative } from '../../../lib/format';
import { Button, Confirm, Field, Input, Sheet, Skeleton } from '../../../components/ui';
import { ProductImage } from '../../catalogue/Swatch';
import { attempt, NO_SHOP, PackBox, ProductPicker, ReasonField, ShopPicker, shopProblem, type ShopChoice } from './parts';

const CLOSE_IDEAS = ['Shop no longer wants it', 'Company stopped making it', 'Added by mistake'];

function ProductLine({ r }: { r: Pick<PendingRow, 'image_path' | 'product_name' | 'trade_name' | 'company_name' | 'size' | 'pieces'> }) {
  return (
    <div className="flex items-center gap-4">
      <ProductImage path={r.image_path} name={r.product_name} category={r.trade_name} className="size-16 shrink-0" rounded="rounded-xl" />
      <div className="min-w-0">
        <p className="label-caps truncate">{r.company_name} · {r.trade_name}</p>
        <p className="font-display text-lg leading-snug font-medium break-words">{r.product_name}</p>
        <p className="text-sm text-ink-mute">Size {r.size} · pack of {r.pieces}</p>
      </div>
    </div>
  );
}

/** Pending packs that belong to an order line. */
export function OrderPendingSheet({ row: r, onClose }: { row: PendingRow; onClose: () => void }) {
  const most = r.pending + r.closed;
  const [value, setValue] = useState(String(r.pending));
  const [note, setNote] = useState(r.note ?? '');
  const [reason, setReason] = useState('');
  const save = useSetPending();
  const n = Number(value || 0);

  const submit = async (to: number) => {
    if (to > most) return toast.error(`Up to ${packs(most)} here. For more, edit the order.`);
    if (await attempt(save.mutateAsync({ item: r.entry_id, packs: to, note, reason }), to ? 'Pending entry updated' : 'Pending packs closed')) onClose();
  };

  return (
    <Sheet open onClose={onClose} title="Pending packs" footer={
      <div className="flex justify-between gap-2">
        <Button variant="ghost" className="text-madder" disabled={save.isPending} onClick={() => submit(0)}>Close it</Button>
        <Button loading={save.isPending} onClick={() => submit(n)}>Save</Button>
      </div>
    }>
      <ProductLine r={r} />
      <dl className="mt-5 grid grid-cols-4 gap-2 rounded-2xl bg-paper-2 p-4 text-center">
        {([['Ordered', r.ordered], ['Sent', r.sent], ['Ready', r.set_aside], ['Pending', r.pending]] as const).map(([k, v]) => <div key={k}><dt className="text-[11px] text-ink-mute">{k}</dt><dd className="tabular font-display text-xl font-medium">{num(v)}</dd></div>)}
      </dl>
      <p className="mt-4 text-sm text-ink-soft">
        <b>{r.shop_name}</b>{r.city && ` · ${r.city}`} · <Link to={`/admin/orders/${r.order_id}`} className="font-semibold text-indigo hover:underline">Order #{r.order_number}</Link> · {dateTime(r.created_at)}
      </p>
      <div className="mt-5 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div><p className="text-[13px] font-semibold text-ink-soft">Packs still to send</p><p className="text-xs text-ink-mute">0 to {num(most)}. For more, <Link to={`/admin/orders/${r.order_id}/edit`} className="font-semibold text-indigo hover:underline">edit the order</Link>.</p></div>
          <PackBox label="Packs still to send" value={value} onChange={setValue} invalid={n > most} />
        </div>
        <Field label="Note (office only)" htmlFor="p-note"><Input id="p-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="When it is expected, or who to call" /></Field>
        <ReasonField value={reason} onChange={setReason} ideas={CLOSE_IDEAS} label="Reason for the change" />
      </div>
    </Sheet>
  );
}

const shopOf = (r: PendingRow | null): ShopChoice => (!r ? NO_SHOP : { ...NO_SHOP, mode: r.source === 'office' ? 'office' : r.retailer_id ? 'registered' : 'typed', retailerId: r.retailer_id, shop_name: r.source === 'office' ? '' : r.shop_name });

/** An entry added by hand: a phone call, or packs the office wants to buy. */
export function EntrySheet({ row, all, onClose }: { row: PendingRow | null; all: PendingRow[]; onClose: () => void }) {
  const navigate = useNavigate();
  const [size, setSize] = useState<{ pack_id: string; label: string } | null>(row && { pack_id: row.pack_id, label: `${row.product_name} · size ${row.size}` });
  const [sizes, setSizes] = useState<StockRow[] | null>(null);
  const [shop, setShop] = useState<ShopChoice>(shopOf(row));
  const [value, setValue] = useState(row ? String(row.pending) : '');
  const [note, setNote] = useState(row?.note ?? '');
  const [reason, setReason] = useState('');
  const [closing, setClosing] = useState(false);
  const save = useSaveEntry();
  const close = useCloseEntry();
  const toOrder = useEntriesToOrder();
  // Everything added by hand for the same shop goes into one order.
  const together = row && row.source !== 'office' ? all.filter((r) => r.source === 'manual' && shopKey(r) === shopKey(row)) : [];

  const submit = async () => {
    if (!size) return toast.error('Choose a product and size');
    if (!Number(value)) return toast.error('Enter how many packs');
    const problem = shopProblem(shop);
    if (problem) return toast.error(problem);
    const ok = await attempt(save.mutateAsync({
      id: row?.entry_id ?? null, packId: size.pack_id, packs: Number(value), retailerId: shop.mode === 'registered' ? shop.retailerId : null, shopName: shop.mode === 'typed' ? shop.shop_name : '', note,
    }), row ? 'Entry saved' : 'Added to the Pending list');
    if (ok) onClose();
  };
  const makeOrder = async () => {
    try {
      const o = await toOrder.mutateAsync(together.map((r) => r.entry_id));
      toast.success(`Order #${o.order_number} made`);
      navigate(`/admin/orders/${o.id}`);
    } catch (e) { toast.error(friendlyError(e)); }
  };

  return (
    <Sheet open onClose={onClose} wide title={row ? 'Edit entry' : 'Add to pending'} footer={
      <div className="flex justify-between gap-2">
        {row ? <Button variant="ghost" className="text-madder" onClick={() => setClosing(true)}>Close it</Button> : <span />}
        <Button loading={save.isPending} onClick={submit}>{row ? 'Save' : 'Add entry'}</Button>
      </div>
    }>
      <div className="space-y-6">
        {!row && <p className="text-sm text-ink-soft">For packs asked for by phone, or that you want to buy. It counts in the Master list, but gets no stock until you turn it into an order.</p>}
        {together.length > 0 && (
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-marigold bg-marigold-100/60 p-4 text-sm">
            <p className="min-w-0 flex-1 basis-52">{together.length === 1 ? 'Turn this into an order so it can get stock.' : `Put this shop’s ${together.length} entries into one order so they can get stock.`}</p>
            <Button size="sm" loading={toOrder.isPending} icon={<ShoppingCart className="size-4" />} onClick={makeOrder}>Make the order</Button>
          </div>
        )}
        <div className="space-y-2">
          <p className="text-[13px] font-semibold text-ink-soft">Product and size</p>
          {size ? (
            <div className="flex items-center gap-3 rounded-2xl border border-indigo bg-indigo-100/50 p-3 text-sm">
              <p className="min-w-0 flex-1 font-semibold break-words">{size.label}</p>
              <button type="button" onClick={() => { setSize(null); setSizes(null); }} className="shrink-0 font-semibold text-indigo hover:underline">Change</button>
            </div>
          ) : sizes ? (
            <div>
              <p className="mb-2 text-sm font-semibold">{sizes[0]!.product_name} <button type="button" onClick={() => setSizes(null)} className="ml-1 font-semibold text-indigo hover:underline">Change</button></p>
              <div className="flex flex-wrap gap-2">{sizes.map((s) => <button key={s.pack_id} type="button" onClick={() => setSize({ pack_id: s.pack_id, label: `${s.product_name} · size ${s.size}` })} className="h-11 min-w-12 rounded-xl border border-line-strong bg-card px-3 font-display font-medium hover:border-indigo hover:bg-indigo hover:text-paper">{s.size}</button>)}</div>
            </div>
          ) : <ProductPicker onPick={setSizes} />}
        </div>
        <div className="flex items-center justify-between gap-4"><p className="text-[13px] font-semibold text-ink-soft">Packs</p><PackBox label="Packs" value={value} onChange={setValue} placeholder="0" /></div>
        <div className="space-y-2"><p className="text-[13px] font-semibold text-ink-soft">For</p><ShopPicker value={shop} onChange={setShop} office details={false} /></div>
        <Field label="Note (optional)" htmlFor="e-note"><Input id="e-note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="How the request came, or when it is needed" /></Field>
      </div>
      <Confirm open={closing} onClose={() => setClosing(false)} loading={close.isPending} title="Close this entry?" confirmLabel="Close entry" body="It leaves both lists. The record is kept with your reason."
        onConfirm={async () => { if (row && await attempt(close.mutateAsync({ id: row.entry_id, reason }), 'Entry closed')) onClose(); }}>
        <ReasonField value={reason} onChange={setReason} ideas={CLOSE_IDEAS} />
      </Confirm>
    </Sheet>
  );
}

/** One Master list row: who is waiting, and its total, which can be changed after a preview. */
export function MasterSheet({ row: r, waiting, onClose, onOpen, onReceive }: { row: MasterRow; waiting: PendingRow[]; onClose: () => void; onOpen: (p: PendingRow) => void; onReceive: () => void }) {
  const [value, setValue] = useState(String(r.pending));
  const save = useSetTotal();
  const total = Number(value || 0);
  const changed = total !== r.pending;
  const preview = useTotalPreview(r.pack_id, total, r.pending, changed);

  return (
    <Sheet open onClose={onClose} wide title="Waiting for stock" footer={changed ? (
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => setValue(String(r.pending))}>Undo</Button>
        <Button loading={save.isPending} disabled={!preview.data} onClick={async () => { if (await attempt(save.mutateAsync({ packId: r.pack_id, total, expected: r.pending }), 'Total changed')) onClose(); }}>Save total</Button>
      </div>
    ) : <Button className="w-full" icon={<PackagePlus className="size-4" />} onClick={onReceive}>{r.counted ? 'Receive stock' : 'Count this product'}</Button>}>
      <ProductLine r={r} />
      <div className="mt-5 flex items-center justify-between gap-4 rounded-2xl bg-paper-2 p-4">
        <div>
          <p className="text-[13px] font-semibold text-ink-soft">Total to buy, in packs</p>
          <p className="tabular text-xs text-ink-mute">{num(total * r.pieces)} pieces</p>
        </div>
        <PackBox label="Total to buy" value={value} onChange={setValue} />
      </div>

      {changed && (
        <div className="mt-4 rounded-2xl border border-marigold bg-marigold-100/50 p-4 text-sm">
          <p className="font-semibold">{total < r.pending ? 'These entries will go down, newest first:' : 'This will be added:'}</p>
          {preview.isError ? <p className="mt-2 text-madder">{friendlyError(preview.error)}</p> : !preview.data ? <Skeleton className="mt-3 h-10" /> : (
            <ul className="mt-2 space-y-1.5">
              {preview.data.map((c, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="min-w-0 truncate">{c.shop_name}{c.order_number && <span className="text-ink-mute"> · #{c.order_number}</span>}</span>
                  <span className="tabular flex shrink-0 items-center gap-1.5 font-semibold">{num(c.from)} <ArrowRight className="size-3.5 text-ink-mute" /> {num(c.to)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <p className="label-caps mt-6 mb-2">Who is waiting</p>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
        {waiting.map((w) => (
          <li key={w.entry_id}>
            <button onClick={() => onOpen(w)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm hover:bg-paper-2/60">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{w.shop_name}</span>
                <span className="block text-xs text-ink-mute">{w.order_number ? `#${w.order_number}` : w.source === 'office' ? 'Added by the office' : 'Added by hand'} · {relative(w.created_at)}{w.hold && ' · on hold'}</span>
              </span>
              <span className="tabular shrink-0 font-bold">{packs(w.pending)}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
