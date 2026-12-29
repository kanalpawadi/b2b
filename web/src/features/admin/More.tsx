import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { Bell, Building2, ChevronRight, Tags, UserRound, Users as UsersIcon } from 'lucide-react';
import { PageHeader } from '../../components/ui';
import { listChild, listParent, Page } from '../../components/motion';
import { useNotifications } from '../../lib/queries';
import { useMe } from '../auth/AuthProvider';

const LINKS = [
  { to: '/admin/companies', label: 'Companies', hint: 'Brands and their products', icon: Building2 },
  { to: '/admin/trades', label: 'Categories', hint: 'Sizes and drawings', icon: Tags },
  { to: '/admin/users', label: 'People', hint: 'Retailers and admins', icon: UsersIcon },
  { to: '/admin/alerts', label: 'Alerts', hint: 'What changed and when', icon: Bell },
  { to: '/admin/account', label: 'Your account', hint: 'Name and settings', icon: UserRound },
];

/** The pages that don't fit in a phone's bottom bar. */
export function More() {
  const me = useMe();
  const unread = useNotifications(me.id).data?.filter((n) => !n.read_at).length ?? 0;
  return (
    <Page>
      <PageHeader eyebrow="Back office" title={<>Everything <em className="text-indigo">else</em></>} />
      <motion.ul variants={listParent} initial="hidden" animate="show" className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-card">
        {LINKS.map(({ to, label, hint, icon: Icon }) => (
          <motion.li key={to} variants={listChild}>
            <Link to={to} className="flex items-center gap-4 p-4 transition hover:bg-paper-2/60">
              <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-indigo-100 text-indigo"><Icon className="size-5" /></span>
              <span className="min-w-0 flex-1"><span className="block font-semibold">{label}</span><span className="block text-sm text-ink-mute">{hint}</span></span>
              {to === '/admin/alerts' && unread > 0 && <span className="tabular rounded-full bg-madder px-2 py-0.5 text-xs font-bold text-white">{unread} new</span>}
              <ChevronRight className="size-5 shrink-0 text-ink-mute" />
            </Link>
          </motion.li>
        ))}
      </motion.ul>
    </Page>
  );
}
