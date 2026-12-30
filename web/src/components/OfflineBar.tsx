import { useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';

const subscribe = (l: () => void) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => { window.removeEventListener('online', l); window.removeEventListener('offline', l); };
};

/** Says so when the connection drops, instead of letting buttons fail one by one. */
export function OfflineBar() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine);
  if (online) return null;
  return (
    <p role="status" className="flex items-center justify-center gap-2 bg-madder px-4 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 text-sm font-semibold text-white">
      <WifiOff className="size-4 shrink-0" /> No internet. Your cart is safe on this phone.
    </p>
  );
}
