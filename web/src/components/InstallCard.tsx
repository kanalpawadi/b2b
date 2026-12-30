import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { install, useInstallWay } from '../lib/install';
import { Button, IconButton } from './ui';

const KEY = 'msc.install-hidden';
const wasHidden = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };

/** Offers to put the app on the home screen. Shows nothing where that isn't possible, or is already done. */
export function InstallCard({ dismissible }: { dismissible?: boolean }) {
  const way = useInstallWay();
  const [hidden, setHidden] = useState(() => Boolean(dismissible) && wasHidden());
  if (!way || hidden) return null;
  const hide = () => { setHidden(true); try { localStorage.setItem(KEY, '1'); } catch { /* storage blocked: it just comes back next time */ } };

  return (
    <section className="mb-6 flex items-center gap-4 rounded-[var(--radius-card)] border border-line bg-card p-4">
      <img src="/brand/app-192.png" alt="" className="size-14 shrink-0 rounded-2xl border border-line" />
      <div className="min-w-0 flex-1">
        <p className="font-display text-lg leading-tight font-medium">Keep it on your phone</p>
        {way === 'button'
          ? <p className="mt-1 text-sm text-ink-soft">Install the app and open it from your home screen.</p>
          : <p className="mt-1 text-sm text-ink-soft">Tap <Share className="mb-0.5 inline size-4" aria-label="Share" /> in your browser, then <b>Add to Home Screen</b>.</p>}
        {way === 'button' && <Button size="sm" className="mt-3" icon={<Download className="size-4" />} onClick={install}>Install</Button>}
      </div>
      {dismissible && <IconButton label="Hide" onClick={hide} className="self-start"><X className="size-4" /></IconButton>}
    </section>
  );
}
