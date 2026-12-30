import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Building2, ClipboardList, FilePlus2, Hourglass, LayoutDashboard, Plus, Search, Store, Tags, UserRound, Users, Warehouse } from 'lucide-react';
import { useCompanies, useDirectory } from '../../lib/queries';
import { matches, openPalette, Palette, type Command } from '../../components/effects/Palette';

const PLACES: Command[] = [
  { id: 'new-order', label: 'Write a new order', to: '/admin/orders/new', icon: <FilePlus2 /> },
  { id: 'today', label: 'Today', to: '/admin', icon: <LayoutDashboard /> }, { id: 'orders', label: 'Orders', to: '/admin/orders', icon: <ClipboardList /> },
  { id: 'stock', label: 'Stock', to: '/admin/stock', icon: <Warehouse /> }, { id: 'pending', label: 'Pending list', to: '/admin/pending', icon: <Hourglass /> },
  { id: 'master', label: 'Master list', to: '/admin/pending?view=master', icon: <Hourglass /> }, { id: 'new-company', label: 'Add a company', to: '/admin/companies/new', icon: <Building2 /> },
  { id: 'companies', label: 'Companies', to: '/admin/companies', icon: <Building2 /> }, { id: 'trades', label: 'Categories', to: '/admin/trades', icon: <Tags /> },
  { id: 'users', label: 'People', to: '/admin/users', icon: <Users /> }, { id: 'alerts', label: 'Alerts', to: '/admin/alerts', icon: <Bell /> }, { id: 'account', label: 'Your account', to: '/admin/account', icon: <UserRound /> },
];

function useOfficeCommands(typed: string): Command[] {
  const companies = useCompanies({ includeHidden: true }).data ?? [];
  const people = useDirectory().data ?? [];
  const places = PLACES.filter((p) => matches(typed, p.label));
  if (!typed) return places;
  return [
    ...places.slice(0, 4),
    ...companies.filter((c) => matches(typed, c.name)).slice(0, 3).map((c) => ({ id: c.id, label: c.name, hint: 'Company', to: `/admin/companies/${c.id}`, icon: <Building2 /> })),
    ...people.filter((p) => matches(typed, p.shop_name, p.full_name, p.city)).slice(0, 4).map((p) => ({ id: p.id, label: p.shop_name || p.full_name, hint: p.city ?? 'Person', to: `/admin/users/${p.id}`, icon: <Store /> })),
    { id: 'in-pending', label: `Find “${typed}” in the pending list`, to: `/admin/pending?q=${encodeURIComponent(typed)}`, icon: <Hourglass /> },
  ];
}

const DROPS = [
  { label: 'New order', to: '/admin/orders/new', icon: <FilePlus2 className="size-5" /> },
  { label: 'Add company', to: '/admin/companies/new', icon: <Building2 className="size-5" /> },
  { label: 'Search', to: null, icon: <Search className="size-5" /> },
];
const spring = { type: 'spring', stiffness: 260, damping: 21 } as const;
const drop = (i: number) => -(i + 1) * 62;

/** The phone's + button. Its choices pull away from it like drops of water: the circles are drawn in a filtered layer, the real buttons sit on top. */
function DropMenu() {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  if (!['/admin', '/admin/orders', '/admin/stock', '/admin/pending'].includes(pathname)) return null;
  return (
    <div className="tab-bar fixed right-4 bottom-[calc(max(0.5rem,env(safe-area-inset-bottom))+4.9rem)] z-40 lg:hidden">
      <AnimatePresence>{open && <motion.button aria-label="Close menu" onClick={() => setOpen(false)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-ink/35" />}</AnimatePresence>
      <svg aria-hidden className="absolute size-0"><filter id="goo" x="-60%" y="-400%" width="220%" height="560%">
        <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="b" /><feColorMatrix in="b" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -9" />
      </filter></svg>
      <div aria-hidden className="absolute inset-0" style={{ filter: 'url(#goo)' }}>
        <span className="absolute inset-0 rounded-full bg-marigold" />
        {DROPS.map((d, i) => <motion.span key={d.label} initial={false} animate={{ y: open ? drop(i) : 0 }} transition={{ ...spring, delay: i * 0.03 }} className="absolute inset-1 rounded-full bg-marigold" />)}
      </div>
      <AnimatePresence>
        {open && DROPS.map((d, i) => {
          const inside = <><span className="absolute right-15 rounded-full bg-paper px-3.5 py-2 text-sm font-bold whitespace-nowrap text-ink shadow-[var(--shadow-lift)]">{d.label}</span>{d.icon}</>;
          const cls = 'relative flex size-full items-center justify-center text-indigo';
          return (
            <motion.div key={d.label} initial={{ y: 0, opacity: 0 }} animate={{ y: drop(i), opacity: 1 }} exit={{ y: 0, opacity: 0 }} transition={{ ...spring, delay: i * 0.03 }} className="absolute inset-0">
              {d.to ? <Link to={d.to} className={cls}>{inside}</Link> : <button onClick={() => { setOpen(false); openPalette(); }} className={cls}>{inside}</button>}
            </motion.div>
          );
        })}
      </AnimatePresence>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Quick actions" className="relative grid size-14 place-items-center rounded-full text-indigo">
        <motion.span animate={{ rotate: open ? 135 : 0 }} transition={spring}><Plus className="size-6" strokeWidth={2.6} /></motion.span>
      </button>
    </div>
  );
}

export const QuickTools = () => <><DropMenu /><Palette useCommands={useOfficeCommands} placeholder="Search pages, companies and shops" /></>;
