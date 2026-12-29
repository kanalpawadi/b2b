import { useState } from 'react';
import { toast } from 'sonner';
import { useCorrectDispatch, useMoveAside, useSamePack, useSetAside, type Dispatch, type SamePack, type SupplyLine } from '../../../lib/officeQueries';
import { packs } from '../../../lib/stock';
import { dateTime, num } from '../../../lib/format';
import type { OrderItem } from '../../../lib/types';
import { Button, Sheet, Skeleton } from '../../../components/ui';
import { attempt, PackBox, ReasonField } from './parts';

/** Moves packs by hand: take them back, add free ones, or swap with another order. */
export function PacksSheet({ item, line, onClose }: { item: OrderItem; line: SupplyLine; onClose: () => void }) {
  const same = useSamePack(line.pack_id);
  const [value, setValue] = useState(String(line.set_aside));
  const aside = useSetAside();
  const most = line.set_aside + line.pending;
  const n = Number(value || 0);
  const others = (same.data?.lines ?? []).filter((l) => l.id !== line.id);
  const waiting = line.set_aside > 0 ? others.filter((l) => l.pending > 0) : [];
  const holding = line.pending > 0 ? others.filter((l) => l.set_aside > 0) : [];

  return (
    <Sheet open onClose={onClose} title={<span className="font-display">{item.product_name}</span>} footer={
      <Button className="w-full" loading={aside.isPending} onClick={async () => {
        if (n > most) return toast.error(`Up to ${packs(most)} on this line`);
        if (await attempt(aside.mutateAsync({ item: line.id, packs: n }), 'Packs updated')) onClose();
      }}>Save</Button>
    }>
      <p className="label-caps mb-4">Size {item.pack_label} · {packs(line.ordered)} ordered</p>
      <div className="flex items-center justify-between gap-4 rounded-2xl border border-line bg-card p-4">
        <div>
          <p className="font-semibold">Packs kept for this order</p>
          <p className="tabular text-xs text-ink-mute">0 to {num(most)}{same.data && ` · ${num(same.data.free)} free on the shelf`}</p>
        </div>
        <PackBox label="Packs kept for this order" value={value} onChange={setValue} invalid={n > most} />
      </div>
      <p className="mt-2 text-sm text-ink-mute">{n < line.set_aside ? 'The rest goes to other orders. This line then waits until you give it packs again.' : line.hold ? 'This line is on hold: new stock skips it. Save to let it have packs again.' : 'New stock goes to the oldest orders by itself. Change this only to override it.'}</p>
      {same.isPending && <Skeleton className="mt-5 h-20" />}
      <Swap title="Give packs to another order" rows={waiting} most={(l) => Math.min(line.set_aside, l.pending)} says={(l) => `waiting for ${num(l.pending)}`} from={() => line.id} to={(l) => l.id} button="Give" onDone={onClose} />
      <Swap title="Take packs from another order" rows={holding} most={(l) => Math.min(line.pending, l.set_aside)} says={(l) => `has ${num(l.set_aside)} ready`} from={(l) => l.id} to={() => line.id} button="Take" onDone={onClose} />
    </Sheet>
  );
}

function Swap({ title, rows, most, says, from, to, button, onDone }: {
  title: string; rows: SamePack[]; most: (l: SamePack) => number; says: (l: SamePack) => string; from: (l: SamePack) => string; to: (l: SamePack) => string; button: string; onDone: () => void;
}) {
  const move = useMoveAside();
  const [typed, setTyped] = useState<Record<string, string>>({});
  if (!rows.length) return null;
  return (
    <div className="mt-6">
      <p className="label-caps mb-2">{title}</p>
      <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
        {rows.map((l) => (
          <li key={l.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
            <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{l.order.shop_name ?? l.order.retailer_name}</span><span className="text-xs text-ink-mute">#{l.order.order_number} · {says(l)}</span></span>
            <PackBox label={`Packs for order ${l.order.order_number}`} value={typed[l.id] ?? String(most(l))} onChange={(v) => setTyped({ ...typed, [l.id]: v })} />
            <Button size="sm" variant="outline" disabled={move.isPending} onClick={async () => {
              const n = Number(typed[l.id] ?? most(l));
              if (n < 1 || n > most(l)) return toast.error(`Enter 1 to ${num(most(l))}`);
              if (await attempt(move.mutateAsync({ from: from(l), to: to(l), packs: n }), `${packs(n)} moved`)) onDone();
            }}>{button}</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Puts right what a delivery that already left really had in it. */
export function CorrectSheet({ dispatch: d, items, supply, onClose }: { dispatch: Dispatch; items: OrderItem[]; supply: Map<string, SupplyLine>; onClose: () => void }) {
  const was = new Map(d.lines.map((l) => [l.order_item_id, l.packs]));
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [reason, setReason] = useState('');
  const save = useCorrectDispatch();
  const sent = items.filter((i) => was.has(i.id));
  const rest = items.filter((i) => !was.has(i.id) && (supply.get(i.id)?.ordered ?? 0) > (supply.get(i.id)?.sent ?? 0));
  const most = (id: string) => { const s = supply.get(id); return s ? s.ordered - s.sent + (was.get(id) ?? 0) : 0; };

  const submit = async () => {
    const lines = Object.entries(typed).map(([item_id, v]) => ({ item_id, packs: Number(v || 0) })).filter((l) => l.packs !== (was.get(l.item_id) ?? 0));
    if (!lines.length) return toast.message('Nothing to change');
    const over = lines.find((l) => l.packs > most(l.item_id));
    if (over) return toast.error(`Only ${packs(most(over.item_id))} can be on this line`);
    if (!reason.trim()) return toast.error('Say why the delivery is being corrected');
    if (await attempt(save.mutateAsync({ id: d.id, lines, reason }), 'Delivery corrected')) onClose();
  };
  const row = (i: OrderItem) => (
    <li key={i.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
      <span className="min-w-0 flex-1"><span className="block truncate font-semibold">{i.product_name}</span><span className="text-xs text-ink-mute">Size {i.pack_label} · up to {num(most(i.id))}</span></span>
      <PackBox label={`${i.product_name} size ${i.pack_label}`} value={typed[i.id] ?? String(was.get(i.id) ?? 0)} invalid={Number(typed[i.id] ?? 0) > most(i.id)} onChange={(v) => setTyped({ ...typed, [i.id]: v })} />
    </li>
  );

  return (
    <Sheet open onClose={onClose} wide title={`Correct delivery ${d.number}`} footer={<Button className="w-full" loading={save.isPending} onClick={submit}>Save correction</Button>}>
      <p className="text-sm text-ink-soft">Sent {dateTime(d.sent_at)}. Enter the packs that really went out. The stock follows the difference.</p>
      <ul className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card">{sent.map(row)}</ul>
      {rest.length > 0 && <><p className="label-caps mt-6 mb-2">Not on this delivery</p><ul className="divide-y divide-line rounded-2xl border border-line bg-card">{rest.map(row)}</ul></>}
      <div className="mt-5"><ReasonField value={reason} onChange={setReason} required ideas={['Counted wrong while packing', 'Shop returned some', 'Left out of the parcel']} /></div>
    </Sheet>
  );
}
