import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight } from 'lucide-react';
import { greeted } from '../../lib/newYear';
import { BRAND, MSC_LOGO } from '../Brand';
import { ease } from '../motion';
import { Button } from '../ui';
import { calm } from './pointer';

const SHOWN_FOR = 9000;

/** The New Year greeting: fireworks over the brand's indigo cloth. Closes itself, or on a tap. */
export default function NewYear({ year }: { year: number }): ReactNode {
  const [open, setOpen] = useState(true);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => { greeted(year); setOpen(false); };

  useEffect(() => {
    if (!open) return;
    button.current?.focus({ preventScroll: true });
    const timer = window.setTimeout(close, SHOWN_FOR);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); // close this, not what is under it
      close();
    };
    window.addEventListener('keydown', onKey, true);
    const before = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { clearTimeout(timer); window.removeEventListener('keydown', onKey, true); document.body.style.overflow = before; };
  }, [open]);

  const [front, last] = [String(year).slice(0, -1), String(year).slice(-1)];
  const old = String(year - 1).slice(-1);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div role="dialog" aria-modal="true" aria-label={`Happy New Year ${year}`} onClick={close}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.45 }}
          className="weave grain fixed inset-0 z-[100] grid cursor-pointer place-items-center overflow-hidden px-6 text-center text-paper">
          <Fireworks />
          <div className="relative">
            <motion.span initial={{ scale: 0, rotate: -25 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 240, damping: 15, delay: 0.25 }}
              className="mx-auto grid size-[clamp(44px,11vh,80px)] place-items-center rounded-[27%] bg-paper p-[clamp(6px,1.4vh,10px)] shadow-[var(--shadow-pop)]">
              <img src={MSC_LOGO} alt="" className="h-full w-auto" />
            </motion.span>
            <h2 className="mt-[min(1.75rem,3vh)] font-display text-[clamp(26px,min(9.5vw,11vh),76px)] leading-none font-medium">
              {['Happy', 'New', 'Year'].map((w, i) => (
                <span key={w} className="inline-block overflow-hidden px-[0.12em] pb-[0.2em] align-bottom">
                  <motion.span className={`inline-block ${w === 'New' ? 'text-marigold italic' : ''}`} initial={{ y: '115%' }} animate={{ y: 0 }} transition={{ duration: 0.8, delay: 0.45 + i * 0.14, ease }}>{w}</motion.span>
                </span>
              ))}
            </h2>
            {/* The last figure of the old year rolls over to the new one. */}
            <p aria-hidden className="tabular mt-1 flex justify-center font-display text-[clamp(64px,min(27vw,25vh),190px)] leading-[1.05] font-semibold text-marigold">
              <motion.span initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.8, ease }}>{front}</motion.span>
              {calm() ? last : (
                <span className="relative inline-block overflow-hidden">
                  <motion.span className="block" initial={{ opacity: 0, y: 0 }} animate={{ opacity: [0, 1, 1], y: [0, 0, '-100%'] }} transition={{ duration: 1.9, times: [0, 0.35, 1], delay: 0.8, ease }}>{old}</motion.span>
                  <motion.span className="absolute inset-0" initial={{ y: '100%' }} animate={{ y: 0 }} transition={{ duration: 1.235, delay: 1.465, ease }}>{last}</motion.span>
                </span>
              )}
            </p>
            <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 2.2, ease }}>
              <p className="mx-auto max-w-sm text-[15.5px] leading-relaxed text-paper/80">Wishing you full shelves and a good year of business.<br /><span className="font-semibold text-paper">{BRAND.name}</span></p>
              <Button ref={button} variant="accent" className="mt-[min(1.5rem,3vh)]" onClick={close}>Continue <ArrowRight className="size-4" /></Button>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

const COLOURS = ['#e09a2c', '#ff9f1c', '#ff5e5b', '#0fb5a2', '#f472b6', '#f4efe6'];
interface Spark { x: number; y: number; vx: number; vy: number; life: number; fade: number; colour: string }
interface Rocket { x: number; y: number; vy: number; top: number; colour: string }

/** Rockets and bursts on a canvas. Someone who asked for less motion gets one still picture. */
function Fireworks() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const c = canvas.getContext('2d');
    if (!c) return;
    let w = 0, h = 0, raf = 0, last = 0, next = 0;
    let sparks: Spark[] = [];
    let rockets: Rocket[] = [];
    const any = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;

    const burst = (x: number, y: number, colour: string) => {
      const n = w < 640 ? 46 : 72;
      const reach = Math.min(w, h) * (0.28 + Math.random() * 0.16);
      const second = any(COLOURS);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const v = reach * (i % 3 ? 1 : 0.55) * (0.9 + Math.random() * 0.2);
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, fade: 0.5 + Math.random() * 0.25, colour: i % 3 ? colour : second });
      }
    };
    // Each spark is a short stitch pointing the way it flies.
    const stitch = (s: Spark, length: number) => {
      c.globalAlpha = Math.max(0, s.life);
      c.strokeStyle = s.colour;
      c.beginPath();
      c.moveTo(s.x, s.y);
      c.lineTo(s.x - s.vx * length, s.y - s.vy * length);
      c.stroke();
    };
    const still = () => {
      sparks = [];
      for (const [x, y] of [[0.18, 0.2], [0.82, 0.16], [0.12, 0.8], [0.88, 0.78]] as const) burst(w * x, h * y, any(COLOURS));
      for (const s of sparks) { s.x += s.vx * 0.45; s.y += s.vy * 0.45; stitch(s, 0.12); }
    };
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth; h = canvas.clientHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.lineWidth = 2; c.lineCap = 'round';
      if (calm()) still();
    };
    const frame = (t: number) => {
      const dt = Math.min(0.04, (t - (last || t)) / 1000);
      last = t;
      c.clearRect(0, 0, w, h);
      if (t > next) {
        rockets.push({ x: w * (0.1 + Math.random() * 0.8), y: h, vy: -h * (0.75 + Math.random() * 0.3), top: h * (0.1 + Math.random() * 0.32), colour: any(COLOURS) });
        next = t + 380 + Math.random() * 420;
      }
      rockets = rockets.filter((r) => {
        r.y += r.vy * dt;
        stitch({ x: r.x, y: r.y, vx: 0, vy: r.vy, life: 0.9, fade: 0, colour: r.colour }, 0.05);
        if (r.y > r.top) return true;
        burst(r.x, r.y, r.colour);
        return false;
      });
      const drag = Math.exp(-1.7 * dt);
      sparks = sparks.filter((s) => {
        s.vx *= drag; s.vy = s.vy * drag + h * 0.1 * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        s.life -= s.fade * dt;
        stitch(s, 0.08);
        return s.life > 0;
      });
      c.globalAlpha = 1;
      raf = requestAnimationFrame(frame);
    };
    fit();
    window.addEventListener('resize', fit);
    if (!calm()) raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('resize', fit); };
  }, []);

  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}
