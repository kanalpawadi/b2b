import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { animate, motion, useAnimationFrame, useInView, useMotionValue, useScroll, useSpring, useTransform, useVelocity, type MotionValue } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { IconButton } from '../ui';
import { calm } from './pointer';

/** An endless strip. Scrolling pushes it along (or back) and leans it over; resting the mouse on it stops it. */
export function Marquee({ children, speed = 45 }: { children: ReactNode; speed?: number }) {
  const box = useRef<HTMLDivElement>(null);
  const seen = useInView(box);
  const half = useRef<HTMLDivElement>(null);
  const held = useRef(false);
  const way = useRef(1);
  const x = useMotionValue(0);
  const { scrollY } = useScroll();
  const v = useSpring(useVelocity(scrollY), { stiffness: 300, damping: 50 });
  const skewX = useTransform(v, [-2500, 0, 2500], [10, 0, -10]);
  useAnimationFrame((_, ms) => {
    const w = half.current?.offsetWidth ?? 0;
    if (!seen || !w || calm()) return;
    const push = v.get();
    if (Math.abs(push) > 60) way.current = push > 0 ? 1 : -1;
    if (held.current) return;
    const next = x.get() - way.current * (speed + Math.abs(push) * 0.25) * (Math.min(ms, 60) / 1000);
    x.set(next <= -w ? next + w : next > 0 ? next - w : next);
  });
  return (
    <div ref={box} onPointerEnter={(e) => { held.current = e.pointerType === 'mouse'; }} onPointerLeave={() => { held.current = false; }}>
      <motion.div style={{ x, skewX }} className="flex w-max whitespace-nowrap">
        <div ref={half} className="flex">{children}</div>
        <div aria-hidden className="flex">{children}</div>
      </motion.div>
    </div>
  );
}

/** The top edge of a section, bulging like liquid while it comes up the screen and flat once it arrives. */
export function WaveEdge({ className }: { className: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'start 25%'] });
  const p = useSpring(scrollYProgress, { stiffness: 90, damping: 16 });
  const d = useTransform(p, (t) => {
    const h = 100 * (1 - t);
    return `M0 100 V${100 - h * 0.35} C 25 ${100 - h * 1.1}, 45 ${100 - h * 0.1}, 65 ${100 - h * 0.75} S 90 ${100 - h * 0.9}, 100 ${100 - h * 0.3} V100 Z`;
  });
  return (
    <div ref={ref} aria-hidden className={clsx('-mb-px h-16 w-full sm:h-28', className)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="block size-full"><motion.path d={d} fill="currentColor" /></svg>
    </div>
  );
}

/** Cards that stay pinned while the next slides over them, each shrinking back a little as it is covered. */
export function StackCards({ children }: { children: ReactNode[] }) {
  const ref = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start 15%', 'end 60%'] });
  return <ol ref={ref} className="space-y-8 lg:space-y-24">{children.map((c, i) => <StackCard key={i} index={i} count={children.length} progress={scrollYProgress}>{c}</StackCard>)}</ol>;
}

function StackCard({ index, count, progress, children }: { index: number; count: number; progress: MotionValue<number>; children: ReactNode }) {
  const scale = useTransform(progress, [index / count, 1], [1, 1 - (count - 1 - index) * 0.045]);
  return <li className="sticky" style={{ top: `${6 + index * 1.1}rem` }}><motion.div style={{ scale }} className="origin-top">{children}</motion.div></li>;
}

const wrap = (n: number, len: number) => ((n % len) + len) % len;
/** How far item i is from the middle, going round the shorter way. */
export const offsetFrom = (i: number, pos: number, len: number) => wrap(i - pos + len / 2, len) - len / 2;

/** A round gallery: drag or swipe it, and it springs to rest on one item. */
export function Coverflow<T extends { id: string }>({ items, label, render, name, onOpen }: { items: T[]; label: string; name: (t: T) => string; render: (t: T) => ReactNode; onOpen: (t: T) => void }) {
  const n = items.length;
  const pos = useMotionValue(0);
  const [at, setAt] = useState(0);
  const drag = useRef<{ x: number; from: number; t: number; lastX: number; v: number; moved: boolean } | null>(null);
  const justDragged = useRef(false);

  const go = (to: number) => {
    const target = Math.round(to);
    setAt(wrap(target, n));
    if (calm()) pos.set(target);
    else animate(pos, target, { type: 'spring', stiffness: 220, damping: 26 });
  };
  const down = (e: PointerEvent) => { justDragged.current = false; pos.stop(); drag.current = { x: e.clientX, from: pos.get(), t: e.timeStamp, lastX: e.clientX, v: 0, moved: false }; };
  const move = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientX - d.x) < 6) return;
    if (!d.moved) { d.moved = true; e.currentTarget.setPointerCapture(e.pointerId); }
    d.v = (e.clientX - d.lastX) / Math.max(1, e.timeStamp - d.t);
    d.lastX = e.clientX; d.t = e.timeStamp;
    pos.set(d.from - (e.clientX - d.x) / 150);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    justDragged.current = d.moved;
    go(pos.get() - (d.moved ? Math.max(-1.5, Math.min(1.5, d.v * 0.9)) : 0));
  };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowRight') { e.preventDefault(); go(Math.round(pos.get()) + 1); }
    if (e.key === 'ArrowLeft') { e.preventDefault(); go(Math.round(pos.get()) - 1); }
  };

  return (
    <div role="group" aria-roledescription="carousel" aria-label={label} onKeyDown={key}>
      <div data-cursor="Drag" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDragStart={(e) => e.preventDefault()}
        className="relative -mx-4 h-[272px] cursor-grab touch-pan-y overflow-x-clip select-none perspective-[1100px] active:cursor-grabbing sm:-mx-6 sm:h-[340px]">
        {items.map((t, i) => (
          <CoverItem key={t.id} i={i} n={n} pos={pos} middle={i === at} label={name(t)} far={Math.abs(offsetFrom(i, at, n)) > 2}
            onPick={() => { if (justDragged.current) return; if (i === at) onOpen(t); else go(Math.round(pos.get()) + offsetFrom(i, Math.round(pos.get()), n)); }}>{render(t)}</CoverItem>
        ))}
      </div>
      <div className="mt-1 flex items-center justify-center gap-2">
        <IconButton label="Previous design" onClick={() => go(Math.round(pos.get()) - 1)}><ChevronLeft className="size-5" /></IconButton>
        <button onClick={() => onOpen(items[at]!)} aria-live="polite" className="w-56 min-w-0 rounded-xl py-1 text-center hover:text-indigo sm:w-80">
          <span className="line-clamp-1 font-display text-xl font-medium">{name(items[at]!)}</span>
          <span className="text-xs font-semibold text-ink-mute">Tap to choose packs</span>
        </button>
        <IconButton label="Next design" onClick={() => go(Math.round(pos.get()) + 1)}><ChevronRight className="size-5" /></IconButton>
      </div>
    </div>
  );
}

function CoverItem({ i, n, pos, middle, far, label, onPick, children }: { i: number; n: number; pos: MotionValue<number>; middle: boolean; far: boolean; label: string; onPick: () => void; children: ReactNode }) {
  const d = useTransform(pos, (p) => offsetFrom(i, p, n));
  const near = (v: number) => Math.max(-1, Math.min(1, v));
  const x = useTransform(d, (v) => `calc(-50% + ${near(v) * 62 + (v - near(v)) * 40}%)`);
  const rotateY = useTransform(d, (v) => near(v) * -42);
  const scale = useTransform(d, (v) => 1 - Math.min(Math.abs(v), 3) * 0.12);
  const opacity = useTransform(d, (v) => Math.max(0, Math.min(1, 3 - Math.abs(v))));
  const zIndex = useTransform(d, (v) => 20 - Math.round(Math.abs(v) * 2));
  return (
    <motion.button type="button" onClick={onPick} tabIndex={middle ? 0 : -1} aria-hidden={far || undefined} aria-label={label}
      style={{ x, rotateY, scale, opacity, zIndex, pointerEvents: far ? 'none' : undefined }} className="absolute top-3 left-1/2 block w-[190px] sm:w-[240px]">
      {children}
    </motion.button>
  );
}

/** Tiles that grow as the mouse glides along them, like a dock. */
export function useDock() {
  const mouse = useMotionValue(Infinity);
  return {
    mouse,
    track: { onPointerMove: (e: PointerEvent) => { if (e.pointerType === 'mouse' && !calm()) mouse.set(e.clientX); }, onPointerLeave: () => mouse.set(Infinity) },
  };
}
export function DockItem({ mouse, children }: { mouse: MotionValue<number>; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const size = useSpring(1, { stiffness: 400, damping: 26 });
  useEffect(() => mouse.on('change', (m) => {
    const r = ref.current?.getBoundingClientRect();
    const away = r && Number.isFinite(m) ? Math.abs(m - r.left - r.width / 2) : Infinity;
    size.set(away < 130 ? 1 + 0.16 * Math.cos((away / 130) * (Math.PI / 2)) : 1);
  }), [mouse, size]);
  return <span ref={ref} className="block"><motion.span style={{ scale: size }} className="block origin-bottom">{children}</motion.span></span>;
}
