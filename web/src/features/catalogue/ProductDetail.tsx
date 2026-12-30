import { useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { ShoppingBag } from 'lucide-react';
import { showIsland } from '../../components/effects/Island';
import { cart } from '../../lib/cart';
import { flyToCart } from '../../lib/fly';
import { num, packSummary } from '../../lib/format';
import { noteCartAdd } from '../../lib/queries';
import type { ProductWithRefs } from '../../lib/types';
import { Button, Stepper } from '../../components/ui';
import { ProductImage } from './Swatch';

/** Photos, details and a stepper for each size: what opens when a design is tapped. */
export function ProductDetail({ product: p, onAdded }: { product: ProductWithRefs; onAdded: () => void }) {
  const [photo, setPhoto] = useState(0);
  const [qty, setQty] = useState<Record<string, number>>({});
  const strip = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);

  const chosen = useMemo(() => p.packs.filter((k) => (qty[k.id] ?? 0) > 0), [p.packs, qty]);
  const packs = chosen.reduce((a, k) => a + qty[k.id]!, 0);
  const pieces = chosen.reduce((a, k) => a + qty[k.id]! * k.pieces, 0);
  // Packs made by the current admin form are one size each; older ones can mix sizes.
  const singleSize = p.packs.every((k) => k.composition.length === 1);

  const add = () => {
    if (!chosen.length) return;
    chosen.forEach((k) => cart.add({
      packId: k.id, productId: p.id, productName: p.name, companyName: p.company?.name ?? '', packLabel: singleSize ? `Size ${k.label}` : k.label,
      packSummary: packSummary(k.composition), piecesPerPack: k.pieces, imagePath: p.image_paths[0] ?? null,
    }, qty[k.id]!));
    noteCartAdd(p.id);
    flyToCart(addRef.current);
    showIsland({ title: `${num(packs)} pack${packs === 1 ? '' : 's'} added`, detail: `${p.name} · ${num(pieces)} pcs`, to: '/cart', action: 'View cart' });
    setQty({});
    onAdded();
  };

  return (
    <div>
      {/* Swipe between photos; the phone's own scrolling does the snapping. */}
      <div ref={strip} onScroll={(e) => setPhoto(Math.round(e.currentTarget.scrollLeft / Math.max(1, e.currentTarget.clientWidth)))}
        className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain rounded-2xl">
        {(p.image_paths.length ? p.image_paths : [undefined]).map((path, i) => (
          <div key={path ?? i} className="w-full shrink-0 snap-center snap-always">
            <ProductImage path={path} name={p.name} category={p.trade?.name} className="aspect-[4/3] w-full sm:aspect-[5/4]" />
          </div>
        ))}
      </div>
      {p.image_paths.length > 1 && (
        <div className="no-scrollbar mt-1 flex gap-2.5 overflow-x-auto p-1.5">
          {p.image_paths.map((path, i) => (
            <button key={path} onClick={() => strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: 'smooth' })} aria-label={`Photo ${i + 1}`} aria-pressed={i === photo} className={clsx('shrink-0 rounded-xl ring-2 ring-offset-2 ring-offset-paper transition', i === photo ? 'ring-indigo' : 'opacity-70 ring-transparent hover:opacity-100')}>
              <ProductImage path={path} name={p.name} className="size-14" rounded="rounded-xl" />
            </button>
          ))}
        </div>
      )}

      <p className="label-caps mt-4">{[p.company?.name, p.trade?.name, p.sku && `Design #${p.sku}`].filter(Boolean).join(' · ')}</p>
      {p.colours.length > 0 && (
        <ul aria-label="Colours" className="mt-3 flex flex-wrap gap-1.5">
          {p.colours.map((col) => <li key={col} className="rounded-full border border-line bg-card px-3 py-1 text-[13px] font-semibold text-ink-soft">{col}</li>)}
        </ul>
      )}
      {p.description && <p className="mt-4 text-[14.5px] leading-relaxed whitespace-pre-line text-ink-soft">{p.description}</p>}

      <p className="label-caps mt-6 mb-3">{singleSize ? 'How many packs of each size?' : 'Choose packs'}</p>
      {p.packs.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line-strong p-4 text-sm text-ink-mute">This design isn’t ready to order yet.</p>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-card">
          {p.packs.map((k) => (
            <li key={k.id} className={clsx('flex items-center gap-3 px-4 py-2.5 transition-colors', (qty[k.id] ?? 0) > 0 && 'bg-marigold-100/40')}>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{k.label}</span>
                <span className="block text-xs text-ink-mute">{singleSize ? `Pack of ${k.pieces} pcs` : `${packSummary(k.composition)} · ${k.pieces} pcs`}</span>
              </span>
              <Stepper value={qty[k.id] ?? 0} min={0} onChange={(n) => setQty({ ...qty, [k.id]: n })} />
            </li>
          ))}
        </ul>
      )}

      <div className="sticky -bottom-6 -mx-6 mt-5 -mb-6 flex items-center justify-between gap-3 border-t border-line bg-paper/95 px-6 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur-md">
        <p className="text-sm leading-tight text-ink-mute" aria-live="polite">
          {packs ? <><b className="tabular block text-lg text-ink">{num(packs)} pack{packs === 1 ? '' : 's'}</b>{num(pieces)} pcs</> : 'Set the packs you want.'}
        </p>
        <Button ref={addRef} size="lg" className="shrink-0 whitespace-nowrap" onClick={add} disabled={!packs} icon={<ShoppingBag className="size-4" />}>Add to cart</Button>
      </div>
    </div>
  );
}
