import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { Toaster } from 'sonner';
import { AuthProvider } from './features/auth/AuthProvider';
import { App } from './App';
import { reloadForNewVersion } from './lib/staleBuild';
import { listenForInstall } from './lib/install';
import { greetingDue } from './lib/newYear';
import { OfflineBar } from './components/OfflineBar';
import { CursorLabel } from './components/effects/pointer';
import './index.css';

listenForInstall();

// A tab left open across a deploy asks for files that no longer exist; load the new build instead.
window.addEventListener('vite:preloadError', () => {
  reloadForNewVersion();
});

// Downloaded only in the first week of January, and only until it has been seen.
const NewYear = lazy(() => import('./components/effects/NewYear').catch((): { default: typeof import('./components/effects/NewYear').default } => ({ default: () => null })));
const greet = greetingDue(window.location.pathname);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: true },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <MotionConfig reducedMotion="user">
          <AuthProvider>
            <OfflineBar />
            <App />
            <CursorLabel />
            {greet && <Suspense fallback={null}><NewYear year={greet} /></Suspense>}
          </AuthProvider>
        </MotionConfig>
      </BrowserRouter>
      <Toaster
        position="top-center"
        offset={{ top: 'calc(env(safe-area-inset-top) + 1rem)' }}
        mobileOffset={{ top: 'calc(env(safe-area-inset-top) + 0.75rem)' }}
        toastOptions={{
          style: { background: 'var(--color-ink)', color: 'var(--color-paper)', border: 'none', borderRadius: '14px', fontFamily: 'var(--font-sans)' },
        }}
      />
    </QueryClientProvider>
  </StrictMode>,
);
