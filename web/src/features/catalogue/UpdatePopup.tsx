import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowRight, Building2, X } from 'lucide-react';
import { useAnnouncements } from '../../lib/queries';
import { relative } from '../../lib/format';
import { ease } from '../../components/motion';
import { Button, useDismiss } from '../../components/ui';
import { useMe } from '../auth/AuthProvider';
import { announcementLink } from './links';
import type { Announcement } from '../../lib/types';

/** First visit on this browser: only updates from the last few days pop up. */
const FIRST_LOOK_DAYS = 3;
const MAX_SHOWN = 4;

function KindBadge({ kind }: { kind: Announcement['kind'] }) {
  if (kind === 'announcement') {
    return (
      <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full ring-2 ring-coral/40 shadow-sm">
        <img src="/icons/announcement.webp" alt="" className="size-full object-cover" />
      </span>
    );
  }
  if (kind === 'product_added') {
    return (
      <span className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-full ring-2 ring-turquoise/45 shadow-sm">
        <img src="/icons/product-added.webp" alt="" className="size-full object-cover" />
      </span>
    );
  }
  return (
    <span className="grid size-9 shrink-0 place-items-center rounded-full bg-gradient-to-br from-turquoise to-indigo text-white shadow-sm">
      <Building2 className="size-4" />
    </span>
  );
}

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

  useDismiss(open, dismiss);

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
            <div className="weave grain relative overflow-hidden px-6 pt-6 pb-5 text-paper">
              <span aria-hidden className="blob -top-12 -right-8 size-40 bg-coral/35" />
              <span aria-hidden className="blob -bottom-14 left-1/3 size-44 bg-turquoise/25" />
              <button onClick={dismiss} aria-label="Close" className="absolute z-10 top-4 right-4 tap grid size-9 place-items-center rounded-full text-paper/75 transition hover:scale-105 hover:bg-paper/15 hover:text-paper active:scale-95">
                <X className="size-5" />
              </button>
              <motion.div
                initial={{ rotate: -18, scale: 0.6 }}
                animate={{ rotate: 0, scale: 1 }}
                whileHover={{ scale: 1.08, rotate: 4 }}
                whileTap={{ scale: 0.94 }}
                transition={{ type: 'spring', stiffness: 320, damping: 15, delay: 0.12 }}
                className="relative inline-block size-14 overflow-hidden rounded-2xl border-2 border-marigold/80 bg-indigo shadow-[0_8px_24px_-6px_rgb(255_159_28/0.6)]"
              >
                <img src="/icons/updates-badge.webp" alt="Updates" className="size-full object-cover" />
              </motion.div>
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
                    <motion.button
                      whileHover={announcementLink(a) ? { x: 4 } : undefined}
                      whileTap={announcementLink(a) ? { scale: 0.985 } : undefined}
                      onClick={() => go(a)}
                      disabled={!announcementLink(a)}
                      className="group flex w-full items-start gap-3 py-3.5 text-left transition-colors enabled:hover:text-indigo disabled:cursor-default"
                    >
                      <KindBadge kind={a.kind} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold group-enabled:group-hover:text-indigo">{a.title}</span>
                        {a.body && <span className="block line-clamp-2 text-[13px] text-ink-soft">{a.body}</span>}
                      </span>
                      <span className="shrink-0 pt-0.5 text-xs text-ink-mute">{relative(a.publish_at)}</span>
                    </motion.button>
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
