import { useId, type ReactNode } from 'react';
import clsx from 'clsx';
import { garmentFor, type Garment } from '../lib/artwork';

// Garments drawn flat, the way a pattern cutter would: cloth, a woven texture,
// and a line of stitching. Colours are written out (not CSS variables) so the
// same drawing can be saved as a PNG.

interface Dye { ground: string; cloth: string; shade: string; thread: string }

const DYES: Record<Garment, Dye> = {
  vest: { ground: '#dfe3ee', cloth: '#fffcf6', shade: '#b9c2da', thread: '#1e2a4a' },
  brief: { ground: '#f8e7c8', cloth: '#2f4275', shade: '#1e2a4a', thread: '#f8e7c8' },
  trunk: { ground: '#dbeadf', cloth: '#34694a', shade: '#234a34', thread: '#dbeadf' },
  bra: { ground: '#f3dcd4', cloth: '#a83c29', shade: '#7d2a1c', thread: '#f8e7c8' },
  panty: { ground: '#ebe4d6', cloth: '#c9654f', shade: '#a83c29', thread: '#fffcf6' },
  slip: { ground: '#1e2a4a', cloth: '#f3dcd4', shade: '#d9a899', thread: '#a83c29' },
  nighty: { ground: '#f8e7c8', cloth: '#6b5885', shade: '#4a3b5c', thread: '#f8e7c8' },
  night_suit: { ground: '#dfe3ee', cloth: '#e09a2c', shade: '#b97512', thread: '#1e2a4a' },
  thermal: { ground: '#34694a', cloth: '#ebe4d6', shade: '#c9bea9', thread: '#34694a' },
  cloth: { ground: '#ebe4d6', cloth: '#a83c29', shade: '#1e2a4a', thread: '#e09a2c' },
};

type Draw = (d: Dye, texture: string) => ReactNode;
const seam = { fill: 'none', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
/** A cloth shape: colour, then the weave over it, then its edge. */
const Piece = ({ d, dye, texture, fill }: { d: string; dye: Dye; texture: string; fill?: string }) => (
  <>
    <path d={d} fill={fill ?? dye.cloth} />
    <path d={d} fill={texture} />
    <path d={d} fill="none" stroke={dye.shade} strokeWidth="2" strokeLinejoin="round" />
  </>
);
const Stitch = ({ d, dye }: { d: string; dye: Dye }) => <path d={d} stroke={dye.thread} strokeDasharray="4 4" {...seam} />;
const Line = ({ d, dye, w = 1.6 }: { d: string; dye: Dye; w?: number }) => <path d={d} stroke={dye.shade} {...seam} strokeWidth={w} />;

const DRAW: Record<Garment, Draw> = {
  vest: (dye, t) => (
    <>
      <Piece dye={dye} texture={t} d="M68 32 L82 32 C82 74 118 74 118 32 L132 32 C131 62 137 82 152 94 L148 168 Q100 178 52 168 L48 94 C63 82 69 62 68 32 Z" />
      <Line dye={dye} w={5} d="M82 32 C82 74 118 74 118 32" />
      <Line dye={dye} w={4} d="M68 32 C69 62 63 82 48 94 M132 32 C131 62 137 82 152 94" />
      <Stitch dye={dye} d="M52 159 Q100 169 148 159" />
    </>
  ),
  brief: (dye, t) => (
    <>
      <Piece dye={dye} texture={t} d="M36 70 Q100 78 164 70 L166 96 C140 104 122 124 119 150 Q100 157 81 150 C78 124 60 104 34 96 Z" />
      <Line dye={dye} w={3} d="M34 96 C60 104 78 124 81 150 M166 96 C140 104 122 124 119 150" />
      <Piece dye={dye} texture="none" fill={dye.thread} d="M36 58 Q100 66 164 58 L164 72 Q100 80 36 72 Z" />
      <Line dye={dye} d="M37 65 Q100 73 163 65" />
      <Stitch dye={dye} d="M84 80 C83 106 88 128 100 148 M116 80 C117 106 112 128 100 148" />
    </>
  ),
  trunk: (dye, t) => (
    <>
      <Piece dye={dye} texture={t} d="M42 58 Q100 66 158 58 L168 146 Q140 154 111 147 L100 112 L89 147 Q60 154 32 146 Z" />
      <Piece dye={dye} texture="none" fill={dye.thread} d="M43 46 Q100 54 157 46 L158 62 Q100 70 42 62 Z" />
      <Line dye={dye} d="M43 54 Q100 62 157 54" />
      <Stitch dye={dye} d="M34 138 Q60 146 87 139 M166 138 Q140 146 113 139" />
      <Line dye={dye} d="M100 68 L100 112 M88 69 C87 88 92 102 100 112" />
    </>
  ),
  bra: (dye, t) => (
    <>
      <path d="M60 84 L68 26 M140 84 L132 26" stroke={dye.cloth} strokeWidth="6" strokeLinecap="round" fill="none" />
      <path d="M22 104 L46 100 L46 126 L24 126 Z M178 104 L154 100 L154 126 L176 126 Z" fill={dye.shade} />
      <Piece dye={dye} texture={t} d="M38 104 C42 86 52 78 62 78 C78 82 90 98 98 112 C98 128 84 142 66 142 C46 142 34 124 38 104 Z" />
      <Piece dye={dye} texture={t} d="M162 104 C158 86 148 78 138 78 C122 82 110 98 102 112 C102 128 116 142 134 142 C154 142 166 124 162 104 Z" />
      <Stitch dye={dye} d="M44 104 C56 100 78 104 92 114 M156 104 C144 100 122 104 108 114" />
      <Stitch dye={dye} d="M42 124 C50 134 72 138 90 128 M158 124 C150 134 128 138 110 128" />
      <path d="M100 110 l-7 -5 v10 z M100 110 l7 -5 v10 z" fill={dye.thread} />
    </>
  ),
  panty: (dye, t) => (
    <>
      <Piece dye={dye} texture={t} d="M34 68 Q100 82 166 68 C160 98 128 108 116 146 Q100 153 84 146 C72 108 40 98 34 68 Z" />
      <path d="M34 68 q8 10 16.5 4 q8 9 16.5 3 q8 9 16.5 3 q8 8 16.5 1 q8 7 16.5 -1 q8 6 16.5 -3 q8 5 16.5 -3 q9 4 16.5 -4" stroke={dye.thread} {...seam} strokeWidth={2.4} />
      <Stitch dye={dye} d="M42 82 C54 100 80 112 90 143 M158 82 C146 100 120 112 110 143" />
      <path d="M100 90 l-8 -5 v11 z M100 90 l8 -5 v11 z" fill={dye.thread} />
    </>
  ),
  slip: (dye, t) => (
    <>
      <path d="M68 62 L74 24 M132 62 L126 24" stroke={dye.cloth} strokeWidth="4" strokeLinecap="round" fill="none" />
      <Piece dye={dye} texture={t} d="M62 62 Q84 60 100 78 Q116 60 138 62 C138 88 142 98 146 114 L158 166 Q100 180 42 166 L54 114 C58 98 62 88 62 62 Z" />
      <path d="M42 166 q7 10 14.5 3 q7 9 14.5 3 q7 9 14.5 2 q7 9 14.5 1 q7 8 14.5 -1 q7 7 14.5 -2 q7 6 14.5 -3 q7 6 14.5 -3" fill={dye.cloth} stroke={dye.thread} strokeWidth="1.8" />
      <Stitch dye={dye} d="M66 69 Q86 68 100 86 Q114 68 134 69" />
      <Line dye={dye} d="M78 112 C74 130 70 148 66 164 M122 112 C126 130 130 148 134 164" />
    </>
  ),
  nighty: (dye, t) => (
    <>
      <Piece dye={dye} texture={t} d="M76 26 Q100 44 124 26 L150 38 L166 72 L144 80 L138 68 L156 170 Q100 184 44 170 L62 68 L56 80 L34 72 L50 38 Z" />
      <path d="M44 170 q9 11 18.7 4 q9 10 18.7 2 q9 10 18.6 1 q9 9 18.7 -1 q9 8 18.7 -2 q9 7 18.6 -4" fill={dye.cloth} stroke={dye.thread} strokeWidth="2" />
      <Line dye={dye} w={4} d="M76 26 Q100 44 124 26" />
      <Stitch dye={dye} d="M64 74 Q100 88 136 74 M37 66 L56 73 M163 66 L144 73" />
      <path d="M100 36 V78" stroke={dye.thread} {...seam} />
      {[46, 57, 68].map((y) => <circle key={y} cx="100" cy={y} r="2.6" fill={dye.thread} />)}
    </>
  ),
  night_suit: (dye, t) => (
    <>
      <Piece dye={dye} texture={t} fill={dye.thread} d="M112 78 L170 78 L180 174 L152 174 L142 112 L132 174 L104 174 Z" />
      <path d="M112 78 H170 V88 H111 Z" fill={dye.cloth} />
      <Piece dye={dye} texture={t} d="M54 28 L78 24 L92 38 L106 24 L128 28 L150 74 L130 84 L123 70 L125 126 L59 126 L61 70 L54 84 L32 74 Z" />
      <path d="M78 24 L92 38 L106 24 L112 44 L92 62 L72 44 Z" fill={dye.shade} />
      <Stitch dye={dye} d="M92 62 V126 M60 118 H124 M36 68 L56 77 M146 68 L128 77" />
      {[74, 90, 106].map((y) => <circle key={y} cx="97" cy={y} r="2.4" fill={dye.thread} />)}
      <Line dye={dye} d="M102 78 H118 V94 H102 Z" />
    </>
  ),
  thermal: (dye, t) => (
    <>
      <Piece dye={dye} texture={t} d="M74 28 Q100 44 126 28 L150 40 L172 142 L150 147 L138 84 L138 168 Q100 177 62 168 L62 84 L50 147 L28 142 L50 40 Z" />
      <Line dye={dye} w={6} d="M74 28 Q100 44 126 28" />
      <path d="M29 134 L51 139 L50 147 L28 142 Z M171 134 L149 139 L150 147 L172 142 Z M62 158 Q100 167 138 158 L138 168 Q100 177 62 168 Z" fill={dye.shade} />
      <Stitch dye={dye} d="M62 84 L66 50 M138 84 L134 50" />
    </>
  ),
  cloth: (dye, t) => (
    <>
      {([['M38 138 H162 Q172 138 172 149 Q172 160 162 160 H38 Q46 149 38 138 Z', dye.shade], ['M34 112 H158 Q168 112 168 123 Q168 134 158 134 H34 Q42 123 34 112 Z', dye.thread], ['M42 86 H164 Q174 86 174 97 Q174 108 164 108 H42 Q50 97 42 86 Z', '#fffcf6'], ['M36 60 H156 Q166 60 166 71 Q166 82 156 82 H36 Q44 71 36 60 Z', dye.cloth]] as const).map(([d, fill]) => (
        <g key={d}><path d={d} fill={fill} /><path d={d} fill={t} /><path d={d} {...seam} stroke="#1a1f2b" strokeOpacity="0.35" /></g>
      ))}
      <path d="M124 60 V160" stroke={dye.thread} strokeWidth="7" />
      <path d="M124 60 C112 40 96 44 104 54 C110 60 118 60 124 60 C136 60 144 58 146 50 C148 40 132 42 124 60 Z" fill="none" stroke={dye.thread} strokeWidth="5" strokeLinejoin="round" />
    </>
  ),
};

/** The drawing on its dyed ground. `id` marks the one a PNG is saved from. */
export function GarmentArt({ garment, className, id, title }: { garment: Garment; className?: string; id?: string; title?: string }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const dye = DYES[garment];
  const dark = dye.ground === '#1e2a4a' || dye.ground === '#34694a';
  return (
    <svg id={id} viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" className={className} role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <pattern id={`g${uid}`} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <path d="M0 0 V10" stroke={dark ? '#ffffff' : '#1a1f2b'} strokeOpacity="0.07" strokeWidth="4" />
        </pattern>
        <pattern id={`w${uid}`} width="5" height="5" patternUnits="userSpaceOnUse">
          <path d="M1 0 V5" stroke={dye.shade} strokeOpacity="0.28" strokeWidth="1.1" />
          {garment === 'thermal' && <path d="M0 2.5 H5" stroke={dye.shade} strokeOpacity="0.4" strokeWidth="1.1" />}
        </pattern>
      </defs>
      <rect x="-200" y="-200" width="600" height="600" fill={dye.ground} />
      <rect x="-200" y="-200" width="600" height="600" fill={`url(#g${uid})`} />
      <ellipse cx="100" cy="184" rx="58" ry="5" fill="#1a1f2b" opacity="0.12" />
      {DRAW[garment](dye, `url(#w${uid})`)}
    </svg>
  );
}

/** A category's drawing: the one an admin chose, or the one its name suggests. */
export function CategoryArt({ category, className, rounded = 'rounded-2xl' }: { category: { name: string; artwork?: string | null }; className?: string; rounded?: string }) {
  return (
    <div className={clsx('overflow-hidden border border-line', rounded, className)}>
      <GarmentArt garment={garmentFor(category)} className="size-full" />
    </div>
  );
}
