import { useRef, useState } from 'react';
import clsx from 'clsx';
import { Check, Download } from 'lucide-react';
import { toast } from 'sonner';
import { GARMENTS, GARMENT_LABEL, guessGarment, type Garment } from '../../lib/artwork';
import { friendlyError } from '../../lib/supabase';
import { svgToPng } from '../../lib/png';
import { useTradeMutations } from '../../lib/queries';
import type { Trade } from '../../lib/types';
import { GarmentArt } from '../../components/Artwork';
import { Button, Sheet } from '../../components/ui';
import { fileSafe, saveBlob } from '../documents/save';
import { attempt } from './office/parts';

/** Chooses the drawing retailers see for a category, with a live preview and a PNG to keep. */
export function DrawingPicker({ category: c, onClose }: { category: Trade; onClose: () => void }) {
  const [pick, setPick] = useState<Garment | null>(GARMENTS.includes(c.artwork as Garment) ? (c.artwork as Garment) : null);
  const [saving, setSaving] = useState(false);
  const { setArtwork } = useTradeMutations();
  const preview = useRef<HTMLDivElement>(null);
  const shown = pick ?? guessGarment(c.name);

  const png = async () => {
    const svg = preview.current?.querySelector('svg');
    if (!svg) return;
    setSaving(true);
    try { saveBlob(await svgToPng(svg), `${fileSafe(c.name)}.png`); } catch (e) { toast.error(friendlyError(e)); }
    setSaving(false);
  };

  return (
    <Sheet open onClose={onClose} wide title={`Drawing for ${c.name}`} footer={
      <div className="flex justify-between gap-2">
        <Button variant="outline" loading={saving} icon={<Download className="size-4" />} onClick={png}>Download PNG</Button>
        <Button loading={setArtwork.isPending} onClick={async () => { if (await attempt(setArtwork.mutateAsync({ id: c.id, artwork: pick }), 'Drawing saved')) onClose(); }}>Save drawing</Button>
      </div>
    }>
      <div ref={preview} className="mx-auto w-full max-w-60 overflow-hidden rounded-[var(--radius-card)] border border-line shadow-[var(--shadow-lift)]">
        <GarmentArt garment={shown} title={`${GARMENT_LABEL[shown]} drawing`} className="aspect-square w-full" />
      </div>
      <p className="mt-3 text-center text-sm text-ink-mute">{pick ? GARMENT_LABEL[pick] : <>{GARMENT_LABEL[shown]}, chosen from the name</>}. Shown on the home page and where a product has no photo.</p>
      <div className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-4" role="radiogroup" aria-label="Drawing">
        <Choice on={pick === null} label="Automatic" garment={guessGarment(c.name)} onPick={() => setPick(null)} />
        {GARMENTS.map((g) => <Choice key={g} on={pick === g} label={GARMENT_LABEL[g]} garment={g} onPick={() => setPick(g)} />)}
      </div>
    </Sheet>
  );
}

function Choice({ on, label, garment, onPick }: { on: boolean; label: string; garment: Garment; onPick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className={clsx('relative overflow-hidden rounded-2xl border text-center transition', on ? 'border-indigo ring-2 ring-indigo/25' : 'border-line hover:border-line-strong')}>
      <GarmentArt garment={garment} className="aspect-square w-full" />
      <span className="block truncate px-1 py-1.5 text-xs font-semibold">{label}</span>
      {on && <span className="absolute top-1.5 right-1.5 grid size-5 place-items-center rounded-full bg-indigo text-paper"><Check className="size-3" /></span>}
    </button>
  );
}

