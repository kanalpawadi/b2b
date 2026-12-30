import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { AnimatePresence, animate, motion, useMotionTemplate, useMotionValue, useSpring, useTransform } from 'motion/react';
import clsx from 'clsx';

// Effects that follow the mouse. None of them run on touch screens, or for
// people whose device asks for less motion.

export const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const byMouse = (e: { pointerType: string }) => e.pointerType === 'mouse' && !calm();

/** Leans toward the mouse and springs back when it leaves. */
export function Magnetic({ children, className, strength = 0.3 }: { children: ReactNode; className?: string; strength?: number }) {
  const x = useSpring(0, { stiffness: 260, damping: 14, mass: 0.5 });
  const y = useSpring(0, { stiffness: 260, damping: 14, mass: 0.5 });
  const move = (e: PointerEvent<HTMLElement>) => {
    if (!byMouse(e)) return;
    const r = e.currentTarget.getBoundingClientRect();
    x.set((e.clientX - r.left - r.width / 2) * strength);
    y.set((e.clientY - r.top - r.height / 2) * strength);
  };
  // The still outer box takes the mouse, a little beyond the button; only the inside moves.
  return (
    <span onPointerMove={move} onPointerLeave={() => { x.set(0); y.set(0); }} className={clsx('-m-3 inline-block p-3', className)}>
      <motion.span style={{ x, y }} className="block">{children}</motion.span>
    </span>
  );
}

/** Tips in 3D toward the mouse, with a soft shine moving across. */
export function Tilt({ children, className, max = 9 }: { children: ReactNode; className?: string; max?: number }) {
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const spring = { stiffness: 300, damping: 24 };
  const rotateY = useSpring(useTransform(px, [0, 1], [-max, max]), spring);
  const rotateX = useSpring(useTransform(py, [0, 1], [max, -max]), spring);
  const shine = useSpring(0, spring);
  const gx = useTransform(px, (v) => `${v * 100}%`);
  const gy = useTransform(py, (v) => `${v * 100}%`);
  const glare = useMotionTemplate`radial-gradient(circle at ${gx} ${gy}, rgb(255 255 255 / 0.5), transparent 55%)`;
  const move = (e: PointerEvent<HTMLElement>) => {
    if (!byMouse(e)) return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width);
    py.set((e.clientY - r.top) / r.height);
    shine.set(1);
  };
  return (
    <motion.span onPointerMove={move} onPointerLeave={() => { px.set(0.5); py.set(0.5); shine.set(0); }}
      whileTap={{ scale: 0.98 }} style={{ rotateX, rotateY, transformPerspective: 800 }} className={clsx('relative block', className)}>
      {children}
      <motion.span aria-hidden style={{ background: glare, opacity: shine }} className="pointer-events-none absolute inset-0 rounded-2xl" />
    </motion.span>
  );
}

/** Put on a `.glow` element: tells its light where the mouse is. */
export const trackGlow = (e: PointerEvent<HTMLElement>) => {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty('--gx', `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty('--gy', `${e.clientY - r.top}px`);
};

/** A word beside the mouse ("View", "Drag") over anything marked data-cursor. The normal pointer stays. */
export function CursorLabel() {
  const [label, setLabel] = useState<string | null>(null);
  const x = useSpring(0, { stiffness: 700, damping: 45 });
  const y = useSpring(0, { stiffness: 700, damping: 45 });
  const shown = useRef(false);
  useEffect(() => {
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches || calm()) return;
    const move = (e: globalThis.PointerEvent) => {
      const next = e.pointerType === 'mouse' ? (e.target as Element | null)?.closest?.<HTMLElement>('[data-cursor]')?.dataset.cursor ?? null : null;
      if (next && !shown.current) { x.jump(e.clientX); y.jump(e.clientY); } else { x.set(e.clientX); y.set(e.clientY); }
      shown.current = Boolean(next);
      setLabel(next);
    };
    const leave = () => { shown.current = false; setLabel(null); };
    window.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    return () => { window.removeEventListener('pointermove', move); document.documentElement.removeEventListener('pointerleave', leave); };
  }, [x, y]);
  return (
    <motion.div aria-hidden style={{ x, y }} className="pointer-events-none fixed top-0 left-0 z-[90]">
      <AnimatePresence>
        {label && (
          <motion.span layout initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }}
            style={{ borderRadius: 99 }} className="absolute top-3 left-3 block origin-top-left bg-marigold px-3 py-1.5 text-xs font-bold whitespace-nowrap text-indigo shadow-[var(--shadow-lift)]">
            {label}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** Wobbles like a reflection in water when the mouse comes over it. */
export function LiquidArt({ children, className }: { children: ReactNode; className?: string }) {
  const id = `liquid${useId().replace(/\W/g, '')}`;
  const map = useRef<SVGFEDisplacementMapElement>(null);
  const run = useRef<{ stop: () => void } | null>(null);
  const [on, setOn] = useState(false);
  const enter = (e: PointerEvent) => {
    if (!byMouse(e)) return;
    run.current?.stop();
    setOn(true);
    run.current = animate(0, 1, { duration: 0.9, ease: 'easeOut', onUpdate: (t) => map.current?.setAttribute('scale', String(Math.sin(t * Math.PI) * 26)), onComplete: () => setOn(false) });
  };
  useEffect(() => () => run.current?.stop(), []);
  return (
    <div onPointerEnter={enter} className={className} style={on ? { filter: `url(#${id})` } : undefined}>
      {on && (
        <svg aria-hidden className="absolute size-0"><filter id={id}>
          <feTurbulence type="fractalNoise" baseFrequency="0.012 0.03" numOctaves={2} result="n" />
          <feDisplacementMap ref={map} in="SourceGraphic" in2="n" scale={0} xChannelSelector="R" yChannelSelector="G" />
        </filter></svg>
      )}
      {children}
    </div>
  );
}

/** A ring of coloured threads thrown outward once, for a finished order. */
export function Burst() {
  const colours = ['var(--color-marigold)', 'var(--color-madder)', 'var(--color-leaf)', 'var(--color-indigo)'];
  if (calm()) return null;
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
      {Array.from({ length: 18 }, (_, i) => {
        const a = (i / 18) * Math.PI * 2;
        const far = 95 + (i % 3) * 28;
        return <motion.span key={i} className="absolute h-4 w-1.5 rounded-full" style={{ background: colours[i % 4], rotate: (a * 180) / Math.PI + 90 }}
          initial={{ x: 0, y: 0, scale: 0, opacity: 1 }} animate={{ x: Math.cos(a) * far, y: Math.sin(a) * far, scale: [0, 1.2, 0.4], opacity: [1, 1, 0] }} transition={{ duration: 1.1, delay: 0.2, ease: [0.16, 1, 0.3, 1] }} />;
      })}
    </span>
  );
}
