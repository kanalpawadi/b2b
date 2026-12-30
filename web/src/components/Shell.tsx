import { useLayoutEffect, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import clsx from 'clsx';
import { Bell, Home, Info, LayoutGrid, LogOut, Search, ShoppingBag, UserRound } from 'lucide-react';
import { Wordmark } from './Brand';
import { useAuth, useMe } from '../features/auth/AuthProvider';
import { useNotifications } from '../lib/queries';
import { useCart, cartTotals } from '../lib/cart';
import { Avatar } from './ui';
import { UpdatePopup } from '../features/catalogue/UpdatePopup';
import { ShopPalette } from '../features/catalogue/ShopPalette';
import { Island } from './effects/Island';
import { openPalette } from './effects/Palette';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  badge?: number;
  /** Left out of the phone's bottom bar, which has room for five. */
  wideOnly?: boolean;
  /** Only in the phone's bottom bar. */
  phoneOnly?: boolean;
  /** Pages reached through this one, so it stays lit while they are open. */
  covers?: string[];
}

function useUnread() {
  const me = useMe();
  const { data } = useNotifications(me.id);
  return data?.filter((n) => !n.read_at).length ?? 0;
}

/** A count on an icon's corner; `inline` puts it after a word instead, so it never covers the word. */
function Badge({ n, inline }: { n: number; inline?: boolean }) {
  return (
    <AnimatePresence>
      {n > 0 && (
        <motion.span
          key={n}
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.4, opacity: 0 }}
          transition={{ type: 'spring', stiffness: 600, damping: 22 }}
          className={clsx('tabular grid h-[18px] min-w-[18px] place-items-center rounded-full bg-madder px-1 text-[10.5px] font-bold text-white', !inline && 'absolute -top-1.5 left-3 ring-2 ring-paper')}
        >
          {n > 99 ? '99+' : n}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/** Route outlet with a cross-fade between screens. */
function AnimatedOutlet() {
  const location = useLocation();
  const key = location.pathname.split('/').slice(0, 3).join('/');
  const how = useNavigationType();
  // A new page starts at its top; going back keeps the place you left.
  useLayoutEffect(() => {
    if (how !== 'POP') window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);
  return (
    <AnimatePresence mode="wait">
      <motion.div key={key}>
        <Outlet />
      </motion.div>
    </AnimatePresence>
  );
}

function BottomBar({ items }: { items: NavItem[] }) {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Main" className="tab-bar glass fixed inset-x-0 bottom-0 z-40 rounded-t-[22px] !border-x-0 !border-b-0 px-[max(0.5rem,env(safe-area-inset-left))] pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] lg:hidden">
      <ul className="mx-auto flex max-w-xl gap-1">
        {items.filter((it) => !it.wideOnly).map((it) => (
          <li key={it.to} className="flex-1">
            <NavLink to={it.to} end={it.end} className="relative flex min-h-13 flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[11px] font-semibold transition-transform active:scale-95">
              {({ isActive: here }) => { const isActive = here || Boolean(it.covers?.some((p) => pathname.startsWith(p))); return (
                <>
                  {isActive && <motion.span layoutId="bottom-pill" className="absolute inset-0 rounded-2xl bg-indigo" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <span className={clsx('relative transition-colors', isActive ? 'text-paper' : 'text-ink-mute')}>
                    {it.icon}
                    <Badge n={it.badge ?? 0} />
                  </span>
                  <span className={clsx('relative transition-colors', isActive ? 'text-paper' : 'text-ink-mute')}>{it.label}</span>
                </>
              ); }}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

// ---------- Retailer: top bar ----------

export function RetailerShell() {
  const me = useMe();
  const { signOut } = useAuth();
  const unread = useUnread();
  const { lines } = useCart();
  const { packs } = cartTotals(lines);
  const navigate = useNavigate();

  const items: NavItem[] = [
    { to: '/', label: 'Home', icon: <Home className="size-5" />, end: true },
    { to: '/catalogue', label: 'Catalogue', icon: <LayoutGrid className="size-5" /> },
    { to: '/orders', label: 'Orders', icon: <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M7 3h10l2 4v14H5V7z" /><path d="M5 7h14M9 12h6M9 16h4" /></svg> },
    { to: '/alerts', label: 'Alerts', icon: <Bell className="size-5" />, badge: unread },
    { to: '/account', label: 'Account', icon: <UserRound className="size-5" /> },
    { to: '/about', label: 'About', icon: <Info className="size-5" />, wideOnly: true },
  ];

  return (
    <div className="min-h-dvh pb-28 lg:pb-12">
      <UpdatePopup />
      <ShopPalette />
      <Island />
      <header className="sticky top-0 z-30 border-b border-line/70 bg-paper/85 pt-[env(safe-area-inset-top)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:gap-6 sm:px-6">
          <NavLink to="/"><Wordmark /></NavLink>
          <nav className="hidden items-center gap-1 lg:flex">
            {items.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.end} className="relative px-4 py-2 text-[14px] font-semibold">
                {({ isActive }) => (
                  <>
                    <span className={clsx('relative flex items-center gap-1.5 transition-colors', isActive ? 'text-ink' : 'text-ink-mute hover:text-ink')}>
                      {it.label}
                      <Badge n={it.badge ?? 0} inline />
                    </span>
                    {isActive && <motion.span layoutId="top-underline" className="absolute inset-x-4 -bottom-[13px] h-[3px] rounded-full bg-marigold" />}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-1">
          <button onClick={openPalette} aria-label="Search" title="Search (Ctrl K)" className="mr-1 hidden h-11 items-center gap-2 rounded-full border border-line bg-card px-4 text-sm font-semibold text-ink-mute transition hover:border-indigo hover:text-indigo lg:flex">
            <Search className="size-4" /> <kbd className="font-sans text-xs">Ctrl K</kbd>
          </button>
          <motion.button
            onClick={() => navigate('/cart')}
            whileTap={{ scale: 0.95 }}
            aria-label={`Cart, ${packs} pack${packs === 1 ? '' : 's'}`}
            className="relative flex h-11 items-center gap-2.5 rounded-full bg-indigo pr-4 pl-3 text-paper"
          >
            <ShoppingBag className="size-[18px]" />
            <span className="hidden text-sm font-semibold sm:inline">Cart</span>
            <AnimatePresence mode="popLayout">
              <motion.span
                key={packs}
                id="cart-count"
                initial={{ y: -14, opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                exit={{ y: 14, opacity: 0 }}
                className="tabular grid h-6 min-w-6 place-items-center rounded-full bg-marigold px-1.5 text-xs font-bold text-indigo"
              >
                {packs}
              </motion.span>
            </AnimatePresence>
          </motion.button>
          <button onClick={signOut} aria-label="Sign out" title="Sign out" className="hidden size-11 place-items-center rounded-full text-ink-soft lg:grid transition hover:bg-paper-2 hover:text-ink">
            <LogOut className="size-[18px]" />
          </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-10">
        <p className="sr-only">Signed in as {me.full_name}</p>
        <AnimatedOutlet />
      </main>
      <BottomBar items={items} />
    </div>
  );
}

// ---------- Admin: sidebar ----------

export function AdminShell({ items, tools }: { items: NavItem[]; tools?: ReactNode }) {
  const me = useMe();
  const { signOut } = useAuth();
  const unread = useUnread();
  const withBadges = items.map((it) => (it.to === '/admin/alerts' || it.phoneOnly ? { ...it, badge: unread } : it));

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_minmax(0,1fr)]">
      <aside className="weave grain relative hidden flex-col overflow-hidden text-paper lg:sticky lg:top-0 lg:flex lg:h-dvh">
        <div className="relative px-6 pt-7 pb-8">
          <Wordmark light />
          <p className="mt-3 inline-flex rounded-full bg-paper/10 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-[0.16em] text-marigold">Back office</p>
        </div>
        <button onClick={openPalette} className="relative mx-3 mb-4 flex h-11 items-center gap-3 rounded-xl border border-paper/15 px-3.5 text-sm font-semibold text-paper/70 transition hover:border-marigold hover:text-paper">
          <Search className="size-4" /><span className="flex-1 text-left">Search</span><kbd className="font-sans text-xs">Ctrl K</kbd>
        </button>
        <nav className="relative flex-1 space-y-0.5 px-3">
          {withBadges.filter((it) => !it.phoneOnly).map((it) => (
            <NavLink key={it.to} to={it.to} end={it.end} className="relative flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-[14.5px] font-semibold">
              {({ isActive }) => (
                <>
                  {isActive && <motion.span layoutId="side-pill" className="absolute inset-0 rounded-xl bg-paper" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <span className={clsx('relative transition-colors', isActive ? 'text-indigo' : 'text-paper/70')}>{it.icon}</span>
                  <span className={clsx('relative flex-1 transition-colors', isActive ? 'text-indigo' : 'text-paper/80 hover:text-paper')}>{it.label}</span>
                  <span className="relative"><Badge n={it.badge ?? 0} inline /></span>
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="relative m-3 flex items-center gap-3 rounded-2xl bg-paper/8 p-3">
          <Link to="/admin/account" title="Your account" className="flex min-w-0 flex-1 items-center gap-3 rounded-xl hover:text-marigold">
            <Avatar name={me.full_name} className="size-9" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{me.full_name}</span>
              <span className="block text-[11.5px] text-paper/60">{me.is_owner ? 'Super admin' : 'Admin'}</span>
            </span>
          </Link>
          <button onClick={signOut} aria-label="Sign out" title="Sign out" className="tap grid size-9 place-items-center rounded-full text-paper/70 hover:bg-paper/10 hover:text-paper">
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>

      <div className="min-w-0 pb-44 lg:pb-12">
        <header className="sticky top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top))] items-center justify-between border-b border-line/70 bg-paper/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:px-8 lg:hidden">
          <NavLink to="/admin"><Wordmark /></NavLink>
          <Link to="/admin/account" aria-label="Your account" className="grid size-11 place-items-center"><Avatar name={me.full_name} className="size-9" /></Link>
        </header>
        <main className="mx-auto max-w-6xl px-4 pt-6 sm:px-8 sm:pt-10">
          <AnimatedOutlet />
        </main>
      </div>
      {tools}
      <BottomBar items={withBadges} />
    </div>
  );
}
