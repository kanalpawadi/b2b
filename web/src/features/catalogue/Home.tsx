import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowRight, Building2 } from 'lucide-react';
import { useAnnouncements, useCatalogue, useCompanies, useCompanyTrades, useTrades } from '../../lib/queries';
import { dateTime, relative } from '../../lib/format';
import { Button, Empty, Skeleton } from '../../components/ui';
import { listChild, listParent, Page } from '../../components/motion';
import { BRAND, MSC_LOGO } from '../../components/Brand';
import { CompanyLogo } from '../../components/CompanyLogo';
import { CategoryArt } from '../../components/Artwork';
import { LiquidArt, trackGlow } from '../../components/effects/pointer';
import { Coverflow } from '../../components/effects/scroll';
import { ProductImage } from './Swatch';
import { announcementLink, catalogueLink } from './links';
import { useMe } from '../auth/AuthProvider';
import { InstallCard } from '../../components/InstallCard';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

const SEEN_KEY = 'msc.updates-seen';

/** When this browser last looked at the updates, so newer ones get a "New" tag. */
function useLastSeen() {
  const [seen] = useState(() => {
    try {
      return localStorage.getItem(SEEN_KEY);
    } catch {
      return null;
    }
  });
  const markSeen = (iso: string) => {
    try {
      localStorage.setItem(SEEN_KEY, iso);
    } catch {
      /* storage blocked: everything just looks new */
    }
  };
  return { seen, markSeen };
}

export function RetailerHome() {
  const me = useMe();
  const companies = useCompanies();
  const trades = useCompanyTrades();

  const counts = useMemo(() => {
    const m = new Map<string, { trades: number; products: number }>();
    trades.data?.forEach((t) => {
      const c = m.get(t.company_id) ?? { trades: 0, products: 0 };
      m.set(t.company_id, { trades: c.trades + 1, products: c.products + t.product_count });
    });
    return m;
  }, [trades.data]);

  return (
    <Page>
      <section className="weave grain relative mb-8 overflow-hidden rounded-[26px] p-5 text-paper sm:p-8">
        <span aria-hidden className="blob -top-24 -right-10 size-64 bg-saffron/35" />
        <span aria-hidden className="blob -bottom-28 left-1/4 size-64 bg-coral/35" />
        <span aria-hidden className="blob -top-16 left-1/2 size-52 bg-turquoise/25" />
        <div className="relative flex items-center gap-4 sm:gap-6">
          <motion.div initial={{ scale: 0.85, rotate: -8, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 18, delay: 0.1 }}
            className="grid size-16 shrink-0 place-items-center rounded-2xl bg-paper p-1.5 shadow-[var(--shadow-pop)] sm:size-28 sm:rounded-[22px] sm:p-2.5">
            <img src={MSC_LOGO} alt={`${BRAND.name} logo`} className="h-full w-auto" />
          </motion.div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-paper/60 uppercase">{greeting()}, {me.full_name.split(' ')[0]}</p>
            <h1 className="mt-1.5 text-[26px] leading-[1.05] font-medium sm:text-[44px]">
              Fill your <em className="text-marigold">shelves.</em>
            </h1>
            <p className="mt-1.5 text-[12.5px] text-paper/70 sm:hidden">Innerwear &amp; nightwear · wholesale</p>
            <p className="mt-2 hidden text-sm text-balance text-paper/70 sm:block">{BRAND.name} · ladies’ &amp; gents’ innerwear and nightwear since 2000.</p>
          </div>
          <Link to="/catalogue" className="hidden shrink-0 sm:block"><Button variant="accent">Browse everything <ArrowRight className="size-4" /></Button></Link>
        </div>
        <Link to="/catalogue" className="relative mt-5 block sm:hidden"><Button variant="accent" className="w-full">Browse everything <ArrowRight className="size-4" /></Button></Link>
      </section>

      <InstallCard dismissible />
      <Updates />
      <Categories />
      <Popular />

      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <p className="label-caps">Companies</p>
          <h2 className="mt-1 text-[26px] leading-tight font-medium">Shop by <em className="text-indigo">brand</em></h2>
        </div>
        {companies.data && <p className="text-sm text-ink-mute">{companies.data.length} {companies.data.length === 1 ? 'company' : 'companies'}</p>}
      </div>

      {companies.isPending ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
          {Array.from({ length: 10 }).map((_, i) => <div key={i} className="space-y-3"><Skeleton className="aspect-square rounded-2xl" /><Skeleton className="h-5 w-3/4" /></div>)}
        </div>
      ) : companies.isError ? (
        <Empty icon={<Building2 className="size-7" />} title="Couldn’t load companies" body="Check your connection and try again." action={<Button variant="outline" onClick={() => companies.refetch()}>Retry</Button>} />
      ) : !companies.data.length ? (
        <Empty icon={<Building2 className="size-7" />} title="No companies yet" body="Brands will appear here as soon as Mukesh Sales adds them." />
      ) : (
        <motion.ul variants={listParent} initial="hidden" animate="show" className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-5">
          {companies.data.map((c) => {
            const n = counts.get(c.id);
            return (
              <motion.li key={c.id} variants={listChild}>
                <Link to={catalogueLink({ brand: c.id })} className="group block">
                  <motion.div onPointerMove={trackGlow} whileHover={{ y: -5 }} transition={{ type: 'spring', stiffness: 400, damping: 26 }} className="glow rounded-2xl">
                    <CompanyLogo path={c.logo_path} name={c.name} className="aspect-square w-full shadow-[var(--shadow-lift)] transition-shadow group-hover:shadow-[var(--shadow-pop)]" />
                  </motion.div>
                  <p className="mt-3 morph-type line-clamp-2 font-display text-[17px] leading-snug font-medium break-words group-hover:text-indigo">{c.name}</p>
                  <p className="text-xs text-ink-mute">
                    {n ? `${n.trades} ${n.trades === 1 ? 'category' : 'categories'} · ${n.products} design${n.products === 1 ? '' : 's'}` : 'Coming soon'}
                  </p>
                </Link>
              </motion.li>
            );
          })}
        </motion.ul>
      )}

      <Link to="/about" className="mt-12 block rounded-2xl border border-line bg-card p-5 text-sm transition hover:border-indigo sm:hidden">
        <span className="label-caps">About us</span>
        <span className="mt-1 flex items-center justify-between font-display text-lg font-medium">{BRAND.name} <ArrowRight className="size-4" /></span>
      </Link>
    </Page>
  );
}

/** Every category with something in it, with its drawing. */
function Categories() {
  const trades = useTrades();
  const counts = useCompanyTrades();
  const rows = (trades.data ?? [])
    .map((t) => ({ ...t, designs: (counts.data ?? []).filter((r) => r.trade_id === t.id).reduce((n, r) => n + r.product_count, 0) }))
    .filter((t) => t.designs > 0);
  if (!rows.length) return null;
  return (
    <section className="mb-10" aria-labelledby="cat-h">
      <p className="label-caps">Categories</p>
      <h2 id="cat-h" className="mt-1 mb-4 text-[26px] leading-tight font-medium">Shop by <em className="text-indigo">garment</em></h2>
      <motion.ul variants={listParent} initial="hidden" animate="show" className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-3.5 overflow-x-auto px-4 pb-3 sm:-mx-6 sm:scroll-px-6 sm:px-6">
        {rows.map((t) => (
          <motion.li key={t.id} variants={listChild} className="w-[124px] shrink-0 snap-start sm:w-[150px]">
            <Link to={catalogueLink({ category: t.id })} className="group block">
              <motion.div whileHover={{ y: -4, rotate: -1 }} transition={{ type: 'spring', stiffness: 400, damping: 22 }}>
                <LiquidArt><CategoryArt category={t} className="aspect-square w-full shadow-[var(--shadow-lift)]" /></LiquidArt>
              </motion.div>
              <p className="mt-2.5 morph-type truncate font-display text-[16.5px] font-medium group-hover:text-indigo">{t.name}</p>
              <p className="text-xs text-ink-mute">{t.designs} design{t.designs === 1 ? '' : 's'}</p>
            </Link>
          </motion.li>
        ))}
      </motion.ul>
    </section>
  );
}

/** The first few designs of the catalogue's own "Most popular" order. */
function Popular() {
  const navigate = useNavigate();
  const list = useCatalogue({ companyId: null, tradeId: null, search: '', sort: 'popular' });
  const items = list.data?.pages[0]?.items.slice(0, 10) ?? [];
  if (items.length < 6) return null;
  return (
    <section className="mb-12" aria-labelledby="pop-h">
      <div className="mb-4 flex items-end justify-between gap-3">
        <div>
          <p className="label-caps">Popular</p>
          <h2 id="pop-h" className="mt-1 text-[26px] leading-tight font-medium">What shops <em className="text-indigo">order most</em></h2>
        </div>
        <Link to="/catalogue" className="-my-3 shrink-0 py-3 text-sm font-semibold text-indigo hover:underline">See all</Link>
      </div>
      <Coverflow items={items} label="Popular designs" name={(p) => p.name} onOpen={(p) => navigate(catalogueLink({ product: p.id }))}
        render={(p) => <ProductImage path={p.image_paths[0]} name={p.name} category={p.trade?.name} className="pointer-events-none aspect-[4/5] w-full shadow-[var(--shadow-pop)]" />} />
    </section>
  );
}

const kindBadge = {
  company_added: (
    <span className="grid size-9 place-items-center rounded-full bg-gradient-to-br from-turquoise to-indigo text-white shadow-sm">
      <Building2 className="size-4" />
    </span>
  ),
  product_added: (
    <span className="grid size-9 place-items-center overflow-hidden rounded-full ring-2 ring-turquoise/45 shadow-sm">
      <img src="/icons/product-added.webp" alt="" className="size-full object-cover" />
    </span>
  ),
  announcement: (
    <span className="grid size-9 place-items-center overflow-hidden rounded-full ring-2 ring-coral/40 shadow-sm">
      <img src="/icons/announcement.webp" alt="" className="size-full object-cover" />
    </span>
  ),
};

function Updates() {
  const list = useAnnouncements(6);
  const { seen, markSeen } = useLastSeen();
  const newest = list.data?.[0]?.publish_at;

  useEffect(() => {
    if (newest) {
      const t = window.setTimeout(() => markSeen(newest), 3000);
      return () => window.clearTimeout(t);
    }
  }, [newest]);

  if (list.isPending) return <Skeleton className="mb-10 h-28" />;
  if (!list.data?.length) return null;

  return (
    <section className="mb-10" aria-labelledby="updates-h">
      <div className="mb-3 flex items-center gap-2.5">
        <motion.span whileHover={{ rotate: 8, scale: 1.1 }} transition={{ type: 'spring', stiffness: 400, damping: 18 }}
          className="grid size-7 place-items-center overflow-hidden rounded-lg border border-marigold/70 bg-indigo shadow-sm">
          <img src="/icons/updates-badge.webp" alt="" className="size-full object-cover" />
        </motion.span>
        <h2 id="updates-h" className="label-caps">Latest updates</h2>
      </div>
      <motion.ul variants={listParent} initial="hidden" animate="show" className="no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:px-6">
        {list.data.map((a) => {
          const fresh = !seen || a.publish_at > seen;
          const to = announcementLink(a);
          const body = (
            <>
              <div className="flex items-center justify-between gap-2">
                {kindBadge[a.kind]}
                {fresh && <span className="rounded-full bg-gradient-to-r from-coral to-saffron px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase shadow-sm">New</span>}
              </div>
              <p className="mt-3 line-clamp-2 font-semibold leading-snug">{a.title}</p>
              {a.body && <p className="mt-1 line-clamp-2 text-sm text-ink-soft">{a.body}</p>}
              <p className="mt-auto pt-3 text-xs text-ink-mute" title={relative(a.publish_at)}>{dateTime(a.publish_at)}</p>
            </>
          );
          const cls = 'card-interactive glow flex h-full w-[260px] flex-col sm:w-full rounded-2xl border border-line bg-card p-4';
          return (
            <motion.li key={a.id} variants={listChild} className="shrink-0 snap-start sm:min-w-[260px] sm:max-w-[420px] sm:flex-1">
              {to ? <Link to={to} onPointerMove={trackGlow} className={`${cls} hover:border-marigold`}>{body}</Link> : <div className={cls}>{body}</div>}
            </motion.li>
          );
        })}
      </motion.ul>
    </section>
  );
}
