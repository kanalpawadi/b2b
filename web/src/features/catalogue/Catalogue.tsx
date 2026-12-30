import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import clsx from 'clsx';
import { LayoutGrid, PackageOpen, Search, ShoppingBag, X } from 'lucide-react';
import { useCart } from '../../lib/cart';
import { useCatalogue, useCompanies, useCompanyTrades, useDesign, useTrades } from '../../lib/queries';
import { num } from '../../lib/format';
import type { CatalogueSort, ProductWithRefs } from '../../lib/types';
import { Button, Empty, Segmented, Sheet, Skeleton } from '../../components/ui';
import { ease, Page } from '../../components/motion';
import { CompanyLogo } from '../../components/CompanyLogo';
import { CategoryArt } from '../../components/Artwork';
import { Tilt } from '../../components/effects/pointer';
import { DockItem, useDock } from '../../components/effects/scroll';
import { useTypedHint } from '../../components/effects/text';
import { ProductImage } from './Swatch';
import { ProductDetail } from './ProductDetail';
import { catalogueLink } from './links';

const SORTS: { value: CatalogueSort; label: string }[] = [
  { value: 'popular', label: 'Most popular' },
  { value: 'newest', label: 'Newest' },
  { value: 'az', label: 'A–Z' },
];
export const readSort = (v: string | null): CatalogueSort => SORTS.find((s) => s.value === v)?.value ?? 'popular';

/** Links from before the catalogue was one page: /companies/:brand and /companies/:brand/trades/:category. */
export function OldCatalogueLink() {
  const { companyId, tradeId } = useParams();
  const [params] = useSearchParams();
  return <Navigate to={catalogueLink({ brand: companyId, category: tradeId, product: params.get('product') })} replace />;
}

/** Every design, filtered by brand and category. The filters and the open design live in the address. */
export function Catalogue() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const brand = params.get('brand');
  const category = params.get('category');
  const q = params.get('q') ?? '';
  const sort = readSort(params.get('sort'));
  const openId = params.get('product');

  const companies = useCompanies();
  const trades = useTrades();
  const counts = useCompanyTrades();
  const list = useCatalogue({ companyId: brand, tradeId: category, search: q, sort });
  const items = useMemo(() => list.data?.pages.flatMap((p) => p.items) ?? [], [list.data]);
  const total = list.data?.pages[0]?.total ?? 0;

  const change = useCallback((patch: Record<string, string | null>) => setParams((cur) => {
    const next = new URLSearchParams(cur);
    for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
    return next;
  }, { replace: true }), [setParams]);

  // Typing filters shortly after the last key, not on every one.
  const [draft, setDraft] = useState(q);
  useEffect(() => setDraft(q), [q]);
  useEffect(() => {
    if (draft.trim() === q) return;
    const t = window.setTimeout(() => change({ q: draft.trim() || null }), 300);
    return () => window.clearTimeout(t);
  }, [draft, q, change]);

  const box = useRef<HTMLInputElement>(null);
  const dock = useDock();

  // Each filter only offers what the other one still leaves something in.
  const live = counts.data ?? [];
  const brands = (companies.data ?? []).filter((c) => c.id === brand || live.some((r) => r.company_id === c.id && (!category || r.trade_id === category)));
  const categories = (trades.data ?? [])
    .map((t) => ({ ...t, designs: live.filter((r) => r.trade_id === t.id && (!brand || r.company_id === brand)).reduce((n, r) => n + r.product_count, 0) }))
    .filter((t) => t.designs > 0 || t.id === category);
  const brandRow = companies.data?.find((c) => c.id === brand);
  const categoryRow = trades.data?.find((t) => t.id === category);

  // Opening a design adds a step to the history, so the Back button closes it.
  const open = (id: string) => setParams((cur) => { const n = new URLSearchParams(cur); n.set('product', id); return n; }, { state: { opened: true } });
  const closing = useRef(false);
  useEffect(() => { closing.current = false; }, [openId]);
  const close = useCallback(() => {
    if (closing.current) return;
    closing.current = true;
    if ((location.state as { opened?: boolean } | null)?.opened) navigate(-1);
    else change({ product: null });
  }, [location.state, navigate, change]);

  const inList = openId ? items.find((p) => p.id === openId) : undefined;
  const byLink = useDesign(openId && !inList && !list.isPending ? openId : null);
  const design = inList ?? byLink.data ?? undefined;
  const last = useRef<ProductWithRefs | undefined>(undefined);
  if (design) last.current = design;
  const shown = openId ? design : last.current; // stays while the sheet slides away

  const { lines } = useCart();
  const inCart = useMemo(() => {
    const m = new Map<string, number>();
    lines.forEach((l) => m.set(l.productId, (m.get(l.productId) ?? 0) + l.packs));
    return m;
  }, [lines]);

  const hint = `Search ${brandRow?.name ?? 'all designs'}`;
  useTypedHint(box, hint, q ? [] : categories.map((t) => t.name.toLowerCase()));

  const filtered = Boolean(brand || category || q);
  return (
    <Page>
      <header className="mb-5 flex items-center gap-4">
        {brandRow && <CompanyLogo path={brandRow.logo_path} name={brandRow.name} className="size-16 shrink-0 shadow-[var(--shadow-lift)] sm:size-20" />}
        <div className="min-w-0">
          <p className="label-caps">{brandRow && categoryRow ? categoryRow.name : 'Catalogue'}</p>
          <h1 className="mt-1 text-[30px] leading-[1.05] font-medium break-words sm:text-[42px]">
            {brandRow?.name ?? categoryRow?.name ?? <>Find your <em className="text-indigo">next bestseller</em></>}
          </h1>
        </div>
      </header>

      <Strip label="Brands" {...dock.track}>
        <DockItem mouse={dock.mouse}><BrandTile on={!brand} onClick={() => change({ brand: null })} name="All brands"><LayoutGrid className="size-5" /></BrandTile></DockItem>
        {brands.map((c) => (
          <DockItem key={c.id} mouse={dock.mouse}><BrandTile on={c.id === brand} onClick={() => change({ brand: c.id === brand ? null : c.id })} name={c.name}>
            <CompanyLogo path={c.logo_path} name={c.name} className="size-full rounded-none border-0" />
          </BrandTile></DockItem>
        ))}
      </Strip>

      <div className="unstick-short sticky top-[calc(4rem+env(safe-area-inset-top))] z-20 -mx-4 bg-paper/92 px-4 py-3 backdrop-blur-md sm:-mx-6 sm:px-6">
        <label className="flex h-11 min-w-0 items-center gap-2.5 rounded-full border border-line bg-card px-4 transition focus-within:border-indigo focus-within:ring-4 focus-within:ring-indigo/10">
          <Search className="size-[18px] shrink-0 text-ink-mute" />
          <input ref={box} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={hint} aria-label="Search designs" className="h-full w-full min-w-0 bg-transparent text-[15px] focus:outline-none" />
          {draft && <button onClick={() => { setDraft(''); change({ q: null }); }} aria-label="Clear search" className="tap grid size-7 shrink-0 place-items-center"><X className="size-4 text-ink-mute" /></button>}
        </label>
        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 sm:-mx-6 sm:px-6" role="group" aria-label="Categories">
          <CategoryPill on={!category} onClick={() => change({ category: null })}>All categories</CategoryPill>
          {categories.map((t) => (
            <CategoryPill key={t.id} on={t.id === category} onClick={() => change({ category: t.id === category ? null : t.id })} art={<CategoryArt category={t} className="size-8 border-0" rounded="rounded-full" />}>
              {t.name} <span className="tabular font-normal opacity-70">{t.designs}</span>
            </CategoryPill>
          ))}
        </div>
      </div>

      <div className="mt-3 mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm text-ink-mute">
        <div className="flex items-center gap-4">
          <p aria-live="polite" className="whitespace-nowrap">{list.isPending ? 'Loading…' : `${num(total)} design${total === 1 ? '' : 's'}`}</p>
          {filtered && <button onClick={() => { setDraft(''); change({ brand: null, category: null, q: null }); }} className="inline-flex h-8 items-center gap-1 font-semibold text-indigo hover:underline"><X className="size-3.5" /> Clear filters</button>}
        </div>
        <Segmented id="catalogue-sort" value={sort} onChange={(v) => change({ sort: v === 'popular' ? null : v })} options={SORTS} />
      </div>

      {list.isPending ? (
        <Grid>{Array.from({ length: 8 }).map((_, i) => <li key={i} className="space-y-3"><Skeleton className="aspect-[4/5] rounded-2xl" /><Skeleton className="h-5 w-2/3" /></li>)}</Grid>
      ) : list.isError && !items.length ? (
        <Empty icon={<PackageOpen className="size-7" />} title="Couldn’t load the catalogue" body="Check your connection and try again." action={<Button variant="outline" onClick={() => list.refetch()}>Retry</Button>} />
      ) : !items.length ? (
        <Empty icon={<PackageOpen className="size-7" />} title={filtered ? 'Nothing matches' : 'Nothing here yet'}
          body={filtered ? 'Try another brand or category, or a shorter search.' : 'Designs appear here as soon as Mukesh Sales adds them.'}
          action={filtered && <Button variant="outline" onClick={() => { setDraft(''); change({ brand: null, category: null, q: null }); }}>Show everything</Button>} />
      ) : (
        <>
          <Grid busy={list.isPlaceholderData}>
            {items.map((p, i) => <DesignCard key={p.id} p={p} index={i % 24} packs={inCart.get(p.id) ?? 0} showBrand={!brand} onOpen={() => open(p.id)} />)}
          </Grid>
          {list.hasNextPage && !list.isPlaceholderData && <More loading={list.isFetchingNextPage} failed={list.isFetchNextPageError} onMore={() => list.fetchNextPage()} />}
        </>
      )}

      <Sheet open={Boolean(openId)} onClose={close} wide title={<span className="line-clamp-2 font-display break-words">{shown?.name ?? 'Design'}</span>}>
        {shown ? <ProductDetail key={shown.id} product={shown} onAdded={close} />
          : byLink.isFetched || byLink.isError
            ? <Empty icon={<PackageOpen className="size-7" />} title={byLink.isError ? 'Couldn’t load this design' : 'No longer available'} body={byLink.isError ? 'Check your connection and try again.' : 'This design has been taken out of the catalogue.'} action={<Button variant="outline" onClick={byLink.isError ? () => byLink.refetch() : close}>{byLink.isError ? 'Retry' : 'See other designs'}</Button>} />
            : <div className="space-y-4"><Skeleton className="aspect-[4/3]" /><Skeleton className="h-40" /></div>}
      </Sheet>
    </Page>
  );
}

function Strip({ label, children, ...rest }: { label: string } & React.HTMLAttributes<HTMLDivElement>) {
  return <div role="group" aria-label={label} {...rest} className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 py-1.5 sm:-mx-6 sm:px-6 pointer-fine:pt-5">{children}</div>;
}

function BrandTile({ on, onClick, name, children }: { on: boolean; onClick: () => void; name: string; children: React.ReactNode }) {
  return (
    <motion.button whileHover={{ y: -3 }} whileTap={{ scale: 0.94 }} transition={{ type: 'spring', stiffness: 450, damping: 24 }} onClick={onClick} aria-pressed={on} title={name} className="group w-[68px] shrink-0 text-center">
      <span className={clsx('mx-auto grid size-[60px] place-items-center overflow-hidden rounded-2xl border bg-card text-indigo transition', on ? 'border-coral ring-2 ring-coral ring-offset-2 ring-offset-paper shadow-md' : 'border-line group-hover:border-marigold')}>{children}</span>
      <span className={clsx('mt-2 block truncate text-[11.5px]', on ? 'font-bold text-ink' : 'font-semibold text-ink-mute')}>{name}</span>
    </motion.button>
  );
}

function CategoryPill({ on, onClick, art, children }: { on: boolean; onClick: () => void; art?: React.ReactNode; children: React.ReactNode }) {
  return (
    <motion.button whileHover={{ y: -1.5 }} whileTap={{ scale: 0.96 }} transition={{ type: 'spring', stiffness: 500, damping: 28 }} onClick={onClick} aria-pressed={on} className={clsx('inline-flex h-10 shrink-0 items-center gap-2 rounded-full border pr-4 text-[13px] font-semibold whitespace-nowrap transition-all', art ? 'pl-1' : 'pl-4', on ? 'border-transparent bg-gradient-to-r from-indigo via-indigo-700 to-plum text-paper shadow-[0_6px_18px_-6px_rgb(124_58_237/0.45)]' : 'border-line bg-card text-ink-soft hover:border-marigold hover:text-ink')}>
      {art}<span>{children}</span>
    </motion.button>
  );
}

function Grid({ busy, children }: { busy?: boolean; children: React.ReactNode }) {
  return <ul className={clsx('grid grid-cols-2 gap-x-3.5 gap-y-7 transition-opacity sm:gap-x-5 md:grid-cols-3 lg:grid-cols-4', busy && 'opacity-50')}>{children}</ul>;
}

export function DesignCard({ p, index = 0, packs, showBrand, onOpen }: { p: ProductWithRefs; index?: number; packs: number; showBrand?: boolean; onOpen: () => void }) {
  return (
    <motion.li initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, delay: Math.min(index, 11) * 0.035, ease }}>
      <button onClick={onOpen} aria-label={`${p.name}, ${p.company?.name ?? ''}`} aria-haspopup="dialog" data-cursor="View" className="group block w-full text-left">
        <Tilt>
          <ProductImage path={p.image_paths[0]} name={p.name} category={p.trade?.name} className="aspect-[4/5] w-full shadow-[var(--shadow-lift)] transition-shadow group-hover:shadow-[var(--shadow-pop)]" />
          {packs > 0 && (
            <motion.span initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="tabular absolute top-2 right-2 inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-marigold to-coral px-2.5 py-1 text-[11px] font-bold text-white shadow-md">
              <ShoppingBag className="size-3" /> {num(packs)}
            </motion.span>
          )}
        </Tilt>
        <span className="mt-3 block px-0.5">
          <span className="label-caps block truncate !text-[10px]">{showBrand ? p.company?.name : p.trade?.name}</span>
          <span className="mt-0.5 line-clamp-2 font-display text-[16.5px] leading-snug font-medium break-words group-hover:text-indigo sm:text-[18px]">{p.name}</span>
          <span className="mt-0.5 block text-[12.5px] text-ink-mute">{p.packs.length} size{p.packs.length === 1 ? '' : 's'}{p.pack_of ? ` · pack of ${p.pack_of}` : ''}</span>
        </span>
      </button>
    </motion.li>
  );
}

/** Loads the next page as it comes near the screen; the button is there if that fails. */
function More({ loading, failed, onMore }: { loading: boolean; failed: boolean; onMore: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const load = useRef(onMore);
  load.current = onMore;
  useEffect(() => {
    if (failed || loading || !ref.current) return;
    const io = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && load.current(), { rootMargin: '600px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [loading, failed]);
  return (
    <div ref={ref} className="grid place-items-center py-10">
      <Button variant="outline" loading={loading} onClick={onMore}>{failed ? 'Try again' : 'Show more designs'}</Button>
    </div>
  );
}
