import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import clsx from 'clsx';
import { ArrowRight, Building2, Megaphone, PackagePlus, Sparkles, X } from 'lucide-react';
import { useAnnouncements } from '../../lib/queries';
import { relative } from '../../lib/format';
import { ease } from '../../components/motion';
import { Button } from '../../components/ui';
import { useMe } from '../auth/AuthProvider';
import { announcementLink } from './links';
import type { Announcement } from '../../lib/types';

/** First visit on this browser: only updates from the last few days pop up. */
const FIRST_LOOK_DAYS = 3;
const MAX_SHOWN = 4;

const icon = {
  company_added: <Building2 className="size-4" />,
  product_added: <PackagePlus className="size-4" />,
  announcement: <Megaphone className="size-4" />,
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, v: string) {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* storage blocked: the popup just shows again next visit */
  }
}

/**
 * A highlighted popup with whatever the admins have posted (or added) since
 * this retailer last looked. New posts arrive live over realtime, so it can
 * open mid-visit too.
 */
export function UpdatePopup() {
  const me = useMe();
  const key = `msc.updates-popup.${me.id}`;
  const list = useAnnouncements(20);
  const navigate = useNavigate();
  const [seen, setSeen] = useState(() => read(key) ?? new Date(Date.now() - FIRST_LOOK_DAYS * 86_400_000).toISOString());

  const fresh = useMemo(() => {
    const rows = (list.data ?? []).filter((a) => a.publish_at > seen);
    // The admins' own posts first, then catalogue additions; newest first within each.
    return [...rows.filter((a) => a.kind === 'announcement'), ...rows.filter((a) => a.kind !== 'announcement')];
  }, [list.data, seen]);

  const open = fresh.length > 0;
  const newest = list.data?.[0]?.publish_at;

  const dismiss = () => {
    const at = newest && newest > seen ? newest : new Date().toISOString();
    write(key, at);
    setSeen(at);
  };

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && dismiss();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const go = (a: Announcement) => {
    const to = announcementLink(a);
    dismiss();
    if (to) navigate(to);
  };

  const shown = fresh.slice(0, MAX_SHOWN);
  const lead = shown[0];

  return createPortal(
    <AnimatePresence>
      {open && lead && (
        <div className="fixed inset-0 z-[70] grid place-items-end p-3 sm:place-items-center sm:p-6">
          <motion.div className="absolute inset-0 bg-ink/45 backdrop-blur-[2px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={dismiss} />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="upd-title"
            className="relative w-full max-w-md overflow-hidden rounded-[26px] border-2 border-marigold bg-paper shadow-[0_0_0_6px_rgb(224_154_44/0.18),var(--shadow-pop)]"
            initial={{ opacity: 0, y: 40, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.35, ease }}
          >
            <div className="weave grain relative px-6 pt-6 pb-5 text-paper">
              <button onClick={dismiss} aria-label="Close" className="absolute top-4 right-4 grid size-9 place-items-center rounded-full text-paper/70 transition hover:bg-paper/10 hover:text-paper">
                <X className="size-5" />
              </button>
              <motion.span initial={{ rotate: -20, scale: 0.6 }} animate={{ rotate: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 14, delay: 0.15 }}
                className="relative inline-grid size-10 place-items-center rounded-full bg-marigold text-indigo">
                <Sparkles className="size-5" />
              </motion.span>
              <p className="relative mt-3 text-[11px] font-semibold tracking-[0.16em] text-paper/60 uppercase">
                {fresh.length === 1 ? 'New update' : `${fresh.length} new updates`} from Mukesh Sales
              </p>
              <h2 id="upd-title" className="relative mt-1 pr-8 text-[26px] leading-tight font-medium">{lead.title}</h2>
              {lead.body && <p className="relative mt-2 text-sm whitespace-pre-line text-paper/80">{lead.body}</p>}
              <p className="relative mt-3 text-xs text-paper/50">{relative(lead.publish_at)}</p>
            </div>

            {shown.length > 1 && (
              <ul className="max-h-[38dvh] divide-y divide-line overflow-y-auto px-6">
                {shown.slice(1).map((a, i) => (
                  <motion.li key={a.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.2 + i * 0.06 }}>
                    <button onClick={() => go(a)} disabled={!announcementLink(a)} className="flex w-full items-start gap-3 py-3.5 text-left enabled:hover:text-indigo disabled:cursor-default">
                      <span className={clsx('mt-0.5 grid size-8 shrink-0 place-items-center rounded-full', a.kind === 'announcement' ? 'bg-indigo text-paper' : 'bg-marigold-100 text-[#8a5a10]')}>{icon[a.kind]}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{a.title}</span>
                        {a.body && <span className="block line-clamp-2 text-[13px] text-ink-soft">{a.body}</span>}
                      </span>
                      <span className="shrink-0 pt-0.5 text-xs text-ink-mute">{relative(a.publish_at)}</span>
                    </button>
                  </motion.li>
                ))}
                {fresh.length > MAX_SHOWN && <li className="py-3 text-xs text-ink-mute">+{fresh.length - MAX_SHOWN} more on your home page</li>}
              </ul>
            )}

            <div className="flex justify-end gap-2 border-t border-line bg-card/60 px-6 py-4">
              {announcementLink(lead) && <Button variant="ghost" onClick={() => go(lead)}>Take a look <ArrowRight className="size-4" /></Button>}
              <Button onClick={dismiss}>Got it</Button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
