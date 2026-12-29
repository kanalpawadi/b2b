import { useState } from 'react';
import { toast } from 'sonner';
import { useChangeStock, useCountStock, useSetLow, useStock, type PackCount } from '../../../lib/officeQueries';
import { byProduct, packs, stockLines, type EntryMode, type StockProduct } from '../../../lib/stock';
import { num } from '../../../lib/format';
import { Button, Segmented, Sheet, Skeleton } from '../../../components/ui';
import { attempt, PackBox, ReasonField } from './parts';

type Mode = EntryMode | 'low';

const HELP: Record<Mode, string> = {
  add: 'Packs that arrived. They go to the shops waiting longest first.',
  remove: 'Packs that left without an order.',
  count: 'What is on the shelf right now, set-aside packs included.',
  low: 'You get an alert when free packs drop to this number. Leave a box empty for no alert.',
};
const IDEAS: Record<EntryMode, string[]> = {
  add: ['New stock', 'Returned by a shop'], remove: ['Damaged', 'Sold over the counter', 'Returned to the company'], count: ['Counted again', 'Typing mistake'],
};

/** Changes the stock of all sizes of one product at once. */
export function StockEditor({ product, onClose, start, onNext }: { product: StockProduct; onClose: () => void; start?: Mode; onNext?: () => void }) {
  const [mode, setMode] = useState<Mode>(start ?? (product.notCounted ? 'count' : 'add'));
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [every, setEvery] = useState('');
  const [reason, setReason] = useState('');
  const count = useCountStock();
  const change = useChangeStock();
  const setLow = useSetLow();
  const busy = count.isPending || change.isPending || setLow.isPending;

  // Low-level boxes start from what is saved; the others start empty.
  const valueOf = (id: string, low: number | null) => typed[id] ?? (mode === 'low' && low !== null ? String(low) : '');
  const entry = mode === 'low' ? null : stockLines(product.sizes, typed, mode);
  const total = entry?.lines.reduce((s, l) => s + Math.abs(l.packs), 0) ?? 0;

  const pick = (m: Mode) => { setMode(m); setTyped({}); setEvery(''); setReason(''); };
  const fill = (v: string) => { setEvery(v); setTyped(Object.fromEntries(product.sizes.map((s) => [s.pack_id, v]))); };

  const save = async (then: () => void) => {
    if (mode === 'low') {
      const lines: PackCount[] = product.sizes.filter((s) => s.on_shelf !== null && typed[s.pack_id] !== undefined).map((s) => ({ pack_id: s.pack_id, packs: typed[s.pack_id] === '' ? -1 : Number(typed[s.pack_id]) }))
        .filter((l) => l.packs !== (product.sizes.find((s) => s.pack_id === l.pack_id)!.low_at ?? -1));
      if (!lines.length) return toast.message('Nothing to change');
      if (await attempt(setLow.mutateAsync(lines), 'Low-stock levels saved')) then();
      return;
    }
    if (entry!.error) return toast.error(entry!.error);
    if (!entry!.lines.length) return toast.message(mode === 'count' ? 'The count already matches' : 'Enter the packs beside a size');
    if (entry!.needsReason && !reason.trim()) return toast.error(mode === 'count' ? 'Say why the count changed' : 'Say why the packs are being removed');
    const args = { lines: entry!.lines, reason };
    const done = await attempt(mode === 'count' ? count.mutateAsync(args) : change.mutateAsync(args),
      mode === 'count' ? `${product.name} counted` : `${packs(total)} ${mode === 'add' ? 'added' : 'taken out'}`);
    if (done) then();
  };

  return (
    <Sheet open onClose={onClose} wide title={<span className="font-display">{product.name}</span>} footer={
      <div className="flex items-center justify-between gap-3">
        <p className="tabular text-sm text-ink-mute">{mode !== 'low' && total > 0 && <><b className="text-ink">{packs(total)}</b> · {entry!.lines.length} size{entry!.lines.length === 1 ? '' : 's'}</>}</p>
        <div className="flex gap-2">
          {onNext && <Button variant="outline" disabled={busy} onClick={() => save(onNext)}>Save &amp; next</Button>}
          <Button loading={busy} onClick={() => save(onClose)}>Save</Button>
        </div>
      </div>
    }>
      <p className="label-caps mb-4">{product.company} · {product.trade}</p>
      <Segmented id="stock-mode" value={mode} onChange={pick} options={[{ value: 'add', label: 'Add packs' }, { value: 'remove', label: 'Take out' }, { value: 'count', label: 'Set count' }, { value: 'low', label: 'Low alert' }]} />
      <p className="mt-3 text-sm text-ink-soft">{HELP[mode]}</p>

      <div className="mt-4 rounded-2xl border border-line bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
          <span className="text-sm font-semibold text-ink-soft">Same for every size</span>
          <PackBox label="Same for every size" value={every} onChange={fill} placeholder="0" />
        </div>
        <ul className="divide-y divide-line">
          {product.sizes.map((s) => {
            const off = (mode === 'low' || mode === 'add' || mode === 'remove') && s.on_shelf === null;
            return (
              <li key={s.pack_id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-16 shrink-0 font-display text-lg font-medium break-words">{s.size}</span>
                <span className="tabular min-w-0 flex-1 text-xs leading-relaxed text-ink-mute">
                  {s.on_shelf === null ? 'Not counted yet' : <><b className="text-ink">{num(s.on_shelf)}</b> on shelf · {num(s.free!)} free</>}
                  {s.pending > 0 && <span className="font-semibold text-madder"> · {num(s.pending)} pending</span>}
                  {!s.live && ' · switched off'}
                </span>
                {off ? <span className="w-20 text-center text-xs text-ink-mute">Count first</span> : (
                  <PackBox label={`Size ${s.size}`} value={valueOf(s.pack_id, s.low_at)} placeholder={mode === 'count' && s.on_shelf !== null ? String(s.on_shelf) : '0'} onChange={(v) => setTyped({ ...typed, [s.pack_id]: v })} />
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {mode !== 'low' && <div className="mt-5"><ReasonField value={reason} onChange={setReason} required={entry!.needsReason} ideas={IDEAS[mode]} /></div>}
    </Sheet>
  );
}

/** The same editor opened from a list that only knows the product's id. */
export function StockEditorFor({ companyId, productId, onClose }: { companyId: string; productId: string; onClose: () => void }) {
  const stock = useStock(companyId);
  const product = byProduct((stock.data ?? []).filter((r) => r.product_id === productId))[0];
  if (product) return <StockEditor product={product} onClose={onClose} />;
  return <Sheet open onClose={onClose} title="Stock">{stock.isPending ? <Skeleton className="h-48" /> : <p className="py-8 text-center text-sm text-ink-mute">This product’s stock couldn’t be loaded.</p>}</Sheet>;
}
