import { useEffect, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check } from 'lucide-react';

interface News { id: number; title: string; detail: string; to: string; action: string }
let news: News | null = null;
const listeners = new Set<() => void>();
const set = (n: News | null) => { news = n; listeners.forEach((l) => l()); };
export const showIsland = (n: Omit<News, 'id'>) => set({ ...n, id: Date.now() });

/** A small pill at the top that opens into the details, then slips away. */
export function Island() {
  const now = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => news);
  const [wide, setWide] = useState(false);
  useEffect(() => {
    if (!now) return;
    setWide(false);
    const a = window.setTimeout(() => setWide(true), 450);
    const b = window.setTimeout(() => setWide(false), 4600);
    const c = window.setTimeout(() => set(null), 5000);
    return () => [a, b, c].forEach(window.clearTimeout);
  }, [now]);
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.6rem)] z-[65] flex justify-center px-3">
      <AnimatePresence>
        {now && (
          <motion.div key="island" layout initial={{ y: -70, scale: 0.7 }} animate={{ y: 0, scale: 1 }} exit={{ y: -80, scale: 0.7, transition: { duration: 0.25 } }} transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            style={{ borderRadius: 28 }} className="pointer-events-auto max-w-full overflow-hidden bg-ink p-2 text-paper shadow-[var(--shadow-pop)]">
            <motion.div layout="position" className="flex items-center gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-leaf"><Check className="size-5" strokeWidth={3} /></span>
              <span className={wide ? 'min-w-0 flex-1' : 'pr-3'}>
                <span className="block text-sm font-bold whitespace-nowrap">{now.title}</span>
                {wide && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="block max-w-56 truncate text-xs text-paper/70">{now.detail}</motion.span>}
              </span>
              {wide && <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }} className="shrink-0"><Link to={now.to} onClick={() => set(null)} className="grid h-11 place-items-center rounded-full bg-marigold px-4 text-sm font-bold whitespace-nowrap text-indigo">{now.action}</Link></motion.span>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
