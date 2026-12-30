import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import clsx from 'clsx';
import { Search } from 'lucide-react';
import { useDismiss } from '../ui';
import { ease } from '../motion';

export interface Command { id: string; label: string; hint?: string; icon: ReactNode; to: string }

const OPEN = 'msc:palette';
export const openPalette = () => window.dispatchEvent(new Event(OPEN));

/** Go anywhere by typing: Ctrl+K (or Cmd+K), arrows, Enter. `useCommands` answers what was typed, and runs only while it is open. */
export function Palette({ useCommands, placeholder }: { useCommands: (typed: string) => Command[]; placeholder: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    const key = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return;
      e.preventDefault();
      setOpen((o) => o || !document.querySelector('[aria-modal="true"]')); // never on top of an open form
    };
    window.addEventListener(OPEN, show);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener(OPEN, show); window.removeEventListener('keydown', key); };
  }, []);
  return createPortal(<AnimatePresence>{open && <Panel useCommands={useCommands} placeholder={placeholder} onClose={() => setOpen(false)} />}</AnimatePresence>, document.body);
}

function Panel({ useCommands, placeholder, onClose }: { useCommands: (typed: string) => Command[]; placeholder: string; onClose: () => void }) {
  const [typed, setTyped] = useState('');
  const [at, setAt] = useState(0);
  const navigate = useNavigate();
  const list = useCommands(typed.trim()).slice(0, 9);
  const on = Math.min(at, list.length - 1);
  useDismiss(true, onClose);
  const run = (c: Command | undefined) => { if (c) { onClose(); navigate(c.to); } };
  return (
    <div className="fixed inset-0 z-[80] flex items-start justify-center px-3 pt-[max(12dvh,env(safe-area-inset-top))]">
      <motion.div className="absolute inset-0 bg-ink/45 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
      <motion.div role="dialog" aria-modal="true" aria-label="Search and go" initial={{ opacity: 0, y: -16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }} transition={{ duration: 0.22, ease }}
        className="glass relative flex max-h-[70dvh] w-full max-w-xl flex-col overflow-hidden rounded-[24px]">
        <label className="flex h-15 shrink-0 items-center gap-3 border-b border-line px-5">
          <Search className="size-5 shrink-0 text-ink-mute" />
          <input autoFocus value={typed} placeholder={placeholder} role="combobox" aria-expanded aria-controls="palette-list" aria-activedescendant={list[on] ? `cmd-${list[on].id}` : undefined} aria-label={placeholder}
            onChange={(e) => { setTyped(e.target.value); setAt(0); }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setAt((on + 1) % Math.max(1, list.length)); }
              if (e.key === 'ArrowUp') { e.preventDefault(); setAt((on - 1 + list.length) % Math.max(1, list.length)); }
              if (e.key === 'Enter') { e.preventDefault(); run(list[on]); }
            }} className="h-full w-full min-w-0 bg-transparent text-base focus:outline-none" />
        </label>
        <ul id="palette-list" role="listbox" className="overflow-y-auto overscroll-contain p-2">
          {list.map((c, i) => (
            <motion.li key={c.id} id={`cmd-${c.id}`} role="option" aria-selected={i === on} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.025, duration: 0.25, ease }}
              onPointerMove={() => setAt(i)} onClick={() => run(c)} className="relative flex min-h-13 cursor-pointer items-center gap-3 rounded-2xl px-3">
              {i === on && <motion.span layoutId="palette-on" className="absolute inset-0 rounded-2xl bg-indigo" transition={{ type: 'spring', stiffness: 600, damping: 42 }} />}
              <span className={clsx('relative [&_svg]:size-5', i === on ? 'text-marigold' : 'text-ink-mute')}>{c.icon}</span>
              <span className={clsx('relative min-w-0 flex-1 truncate font-semibold', i === on && 'text-paper')}>{c.label}</span>
              {c.hint && <span className={clsx('relative shrink-0 text-xs', i === on ? 'text-paper/70' : 'text-ink-mute')}>{c.hint}</span>}
            </motion.li>
          ))}
          {!list.length && <li className="px-3 py-6 text-center text-sm text-ink-mute">Nothing found. Try a shorter word.</li>}
        </ul>
      </motion.div>
    </div>
  );
}

export const matches = (typed: string, ...words: (string | null | undefined)[]) => {
  const t = typed.toLowerCase();
  return !t || words.some((w) => w?.toLowerCase().includes(t));
};
