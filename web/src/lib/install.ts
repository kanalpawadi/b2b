import { useSyncExternalStore } from 'react';

// Putting the app on the home screen. Android and desktop Chrome offer it
// through an event, which comes early and only once, so it is kept here.
// iPhones have no such event: there the person uses the Share menu.

interface InstallEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }

let offer: InstallEvent | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export function listenForInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e as InstallEvent; tell(); });
  window.addEventListener('appinstalled', () => { offer = null; tell(); });
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => undefined));
  }
}

const isInstalled = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
/** iPads say they are Macs, but Macs have no touch screen. */
const isApplePhone = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export type InstallWay = 'button' | 'share-menu' | null;

/** How this device can install the app, or null when it can't or already has. */
export function useInstallWay(): InstallWay {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    () => (isInstalled() ? null : offer ? 'button' : isApplePhone() ? 'share-menu' : null),
  );
}

export async function install() {
  const e = offer;
  if (!e) return;
  offer = null; // it can only be used once
  await e.prompt();
  await e.userChoice;
  tell();
}
