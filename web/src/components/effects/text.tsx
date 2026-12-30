import { useEffect, useId, useState, type ReactNode, type RefObject } from 'react';
import { motion, useScroll, useSpring, useTransform } from 'motion/react';
import { ease } from '../motion';
import { calm } from './pointer';

/** Words rise from behind a line, one after another. *Stars* mark the words set in the accent style. */
export function SplitText({ text }: { text: string }) {
  let accent = false;
  const words: { w: string; accent: boolean }[] = [];
  for (const raw of text.split(' ')) {
    if (raw.startsWith('*')) accent = true;
    words.push({ w: raw.replace(/\*/g, ''), accent });
    if (raw.endsWith('*')) accent = false;
  }
  return (
    <motion.span initial="hidden" whileInView="show" viewport={{ once: true, margin: '-60px' }} transition={{ staggerChildren: 0.06 }}>
      {words.map(({ w, accent: a }, i) => (
        <span key={i}>
          <span className="-my-[0.18em] inline-block overflow-hidden py-[0.18em] pr-[0.06em] align-bottom">
            <motion.span className={a ? 'inline-block text-indigo italic' : 'inline-block'} variants={{ hidden: { y: '115%' }, show: { y: 0, transition: { duration: 0.7, ease } } }}>{w}</motion.span>
          </span>{i < words.length - 1 && ' '}
        </span>
      ))}
    </motion.span>
  );
}

const GLYPHS = 'ABCDEFGHJKLMNPRSTUVWXYZ0123456789#%&';

/** Letters spin through others before settling on the real ones. Screen readers get the real text. */
export function Scramble({ text }: { text: string }) {
  const [shown, setShown] = useState(text);
  useEffect(() => {
    if (calm()) { setShown(text); return; }
    let step = 0;
    const t = window.setInterval(() => {
      step += 0.5;
      setShown([...text].map((c, i) => (c === ' ' || i < step - 3 ? c : GLYPHS[Math.floor(Math.random() * GLYPHS.length)])).join(''));
      if (step - 3 >= text.length) window.clearInterval(t);
    }, 35);
    return () => window.clearInterval(t);
  }, [text]);
  return <span><span className="sr-only">{text}</span><span aria-hidden className="tabular">{shown}</span></span>;
}

/** Types ideas into an empty search box, once through the list. Any typing or tap stops it. */
export function useTypedHint(ref: RefObject<HTMLInputElement | null>, rest: string, ideas: string[]) {
  const list = ideas.slice(0, 5).join('|');
  useEffect(() => {
    const el = ref.current;
    if (!el || !list || calm()) return;
    const words = list.split('|');
    let w = 0, n = 0, back = false, t = 0;
    const stop = () => { window.clearTimeout(t); el.placeholder = rest; };
    const tick = () => {
      const word = words[w]!;
      n += back ? -1 : 1;
      el.placeholder = `Search ${word.slice(0, n)}`;
      let wait = back ? 28 : 75;
      if (n === word.length) { back = true; wait = 1300; }
      if (n === 0) { back = false; w += 1; wait = 250; }
      if (w >= words.length) { stop(); return; }
      t = window.setTimeout(tick, wait);
    };
    t = window.setTimeout(tick, 1500);
    el.addEventListener('focus', stop);
    return () => { stop(); el.removeEventListener('focus', stop); };
  }, [ref, rest, list]);
}

/** Text around a circle that turns as the page scrolls. */
export function CircleText({ text, className }: { text: string; className?: string }) {
  const id = useId();
  const { scrollY } = useScroll();
  const rotate = useSpring(useTransform(scrollY, (v) => v * 0.18), { stiffness: 60, damping: 18 });
  return (
    <motion.svg viewBox="0 0 200 200" aria-hidden style={{ rotate }} className={className}>
      <path id={id} d="M100 8a92 92 0 1 1 0 184a92 92 0 1 1 0-184" fill="none" />
      <text className="fill-current text-[7.4px] font-bold uppercase"><textPath href={`#${id}`} textLength="572" lengthAdjust="spacing">{text}</textPath></text>
    </motion.svg>
  );
}

/** Two states of the same thing, one drawn over the other, with a handle between them. */
export function Compare({ before, after, label }: { before: ReactNode; after: ReactNode; label: string }) {
  const [at, setAt] = useState(50);
  return (
    <div data-cursor="Drag" className="relative overflow-hidden rounded-[28px] border border-line shadow-[var(--shadow-pop)] select-none has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-4 has-[input:focus-visible]:outline-marigold">
      {after}
      <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - at}% 0 0)` }}>{before}</div>
      <div aria-hidden className="absolute inset-y-0 w-1 -translate-x-1/2 bg-marigold" style={{ left: `${at}%` }}>
        <span className="absolute top-1/2 left-1/2 grid size-12 -translate-1/2 place-items-center rounded-full border-4 border-paper bg-marigold text-lg font-bold text-indigo shadow-[var(--shadow-lift)]">↔</span>
      </div>
      {/* A real slider, so fingers, mouse and arrow keys all work. */}
      <input type="range" min={2} max={98} value={at} onChange={(e) => setAt(Number(e.target.value))} aria-label={label} className="absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0" />
    </div>
  );
}
