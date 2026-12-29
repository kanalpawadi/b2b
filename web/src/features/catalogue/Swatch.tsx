import { useState } from 'react';
import clsx from 'clsx';
import { imageUrl } from '../../lib/supabase';
import { guessGarment } from '../../lib/artwork';
import { GarmentArt } from '../../components/Artwork';

const DYES = [
  ['#1e2a4a', '#2f4275'],
  ['#7a2e22', '#b4432e'],
  ['#2f5a43', '#3d7a55'],
  ['#8a5a10', '#e09a2c'],
  ['#4a3b5c', '#6b5885'],
];

/**
 * Product photo in a stitched frame. With no photo it shows the category's
 * garment drawing, or a dyed-cloth swatch when no category is given. The photo is never cropped: whatever its shape, all of it shows.
 */
export function ProductImage({ path, name, category, className, rounded = 'rounded-2xl' }: { path: string | null | undefined; name: string; category?: string; className?: string; rounded?: string }) {
  const [failed, setFailed] = useState(false);
  const url = imageUrl(path);
  const [a, b] = DYES[[...name].reduce((h, c) => h + c.charCodeAt(0), 0) % DYES.length]!;

  if (url && !failed) {
    return (
      <div className={clsx('overflow-hidden border border-line bg-card', rounded, className)}>
        {/* Multiply lets a white studio background melt into the frame. The padding is on the
            photo, not the frame: a percentage on the frame would be of whatever it sits in. */}
        <img src={url} alt={name} loading="lazy" decoding="async" onError={() => setFailed(true)} className="size-full object-contain p-[5%] mix-blend-multiply" />
      </div>
    );
  }
  if (category) {
    return <div className={clsx('overflow-hidden border border-line', rounded, className)}><GarmentArt garment={guessGarment(category)} title={name} className="size-full" /></div>;
  }
  return (
    <div
      className={clsx('relative grid place-items-center overflow-hidden', rounded, className)}
      style={{
        backgroundColor: a,
        backgroundImage: `repeating-linear-gradient(45deg, ${b}55 0 3px, transparent 3px 11px), repeating-linear-gradient(-45deg, #00000022 0 3px, transparent 3px 11px)`,
      }}
      aria-label={name}
    >
      <span className="font-display text-[clamp(1.5rem,5vw,2.75rem)] font-medium text-white/85 italic">
        {name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('')}
      </span>
    </div>
  );
}
